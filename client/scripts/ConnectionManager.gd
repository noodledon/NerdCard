## ConnectionManager — autoload singleton (T18).
##
## Single ingress/egress point between Godot and the server. Wraps
## RawWsClient (scripts/raw-ws-client.gd) because T5 verification
## (scripts/colyseus-verify.md) found the official colyseus-godot SDK
## unavailable under Godot 4.7 — SDK-BROKEN-FALLBACK. The SDK stub
## (ColyseusConnection.gd) was removed in wave-14 T3; this is the ONLY
## client transport.
##
## Wire protocol (client <-> server), matching server/src/shared/messages.ts:
##   Outgoing intents: the ten canonical ClientMessage types verbatim, each a
##     JSON object `{"type": "<name>", ...fields}` with exactly the field
##     names in the server's Zod schemas.
##   Incoming: `{"type": "state_snapshot", "state": {...GameRoomState...}}`
##     mirrors ServerMessage's StateSnapshotSchema; `{"type": "error", "code",
##     "message", "retryable"}` mirrors ServerErrorSchema.
##   Join handshake: `{"type": "join_room", "room": <room_name — each name
##     is an isolated game; blank falls back to "nerdiclash">,
##     "mode": <GameMode — blank falls back to "nerdiclash"; a live room
##     that disagrees answers MODE_MISMATCH (wave-13 M1)>,
##     "maxPlayers": <optional integer 2–8; captured on the creating join,
##     default 2 so a pre-N-player client still opens a 2P room>,
##     "displayName": <optional>, "sessionId": <optional>,
##     "reconnectToken": <optional>,
##     "identity": <optional — stable per-install UUID from
##     user://identity.cfg; the bridge keys match stats on it (wave-22)>}`
##     outbound,
##     `{"type": "joined", "sessionId": "...", "role": "p1"|"p2"|…,
##     "reconnectToken": "...", "mode": <the room's GameMode>}` inbound.
##     Sending the prior sessionId + reconnectToken pair reclaims a
##     disconnected seat (json-bridge.ts handleJoin reconnection branch);
##     the token proves seat ownership — sessionIds are guessable.
##   Room directory: `{"type": "list_rooms"}` outbound is lobby-level — the
##     bridge answers ANY connected socket, seated or not, with
##     `{"type": "room_list", "rooms": [{"name", "playerCount", "maxPlayers",
##     "connected", "phase"}]}`. Pull-only: nothing streams the list, clients re-ask.
##   Leave-to-lobby: `{"type": "leave_room"}` outbound unseats this client
##     exactly like a drop (isConnected=false, seat stays reclaimable via
##     its token while the room lives) but keeps the socket open — the
##     bridge replies `{"type": "left_room"}` instead of closing.
##
## Transport reality: the JSON bridge (server/src/json-bridge.ts) is live at
## ws://localhost:2568 — outside the Zod ClientMessage union by design. It
## accepts `join_room`, replies `joined` (sessionId + role), answers each
## intent with `ack`/`error`, and streams a per-player-filtered
## `state_snapshot` every 100ms.

extends Node

signal connected(role: String)
signal state_changed(snapshot: Dictionary)
signal error(code: String, message: String)
## Emitted on a game_event 'rematch' whose actorId is the opponent's — our
## own vote is already reflected by the Rematch button's waiting state.
signal rematch_offered(actor_id: String)

## Emitted on a game_event 'auto_draw' — the server resolved an absent
## player's draw on the 15s draw deadline (wave-15). Actor is the seat that
## got auto-drawn (ours or the opponent's); snapshots carry the new hand.
signal auto_drawn(actor_id: String)
## Carries the rooms array of a room_list reply (see send_list_rooms).
signal room_listed(rooms: Array)
## Carries a `stats` reply (wave-20): {name, you, recent, top}.
signal stats_received(stats: Dictionary)
## Emitted when the bridge answers our leave_room with left_room — the
## socket stays open (lobby browsing still works), but the seat is gone
## and GameModel was already reset: sessionId/token are cleared so the
## next Connect is a deliberate fresh join, never a surprise reclaim.
signal room_left()

## Emitted for EVERY game_event the bridge relays — event name, acting
## seat, and the raw details dict — so the match feed can narrate plays
## the dedicated signals don't cover. The specific signals above
## (rematch_offered/auto_drawn) still fire on top of this one.
signal match_event(event: String, actor_id: String, details: Dictionary)

const RawWsClientScript = preload("res://scripts/raw-ws-client.gd")

## Delay before the single auto-retry after a drop — gives the bridge a
## beat to process the old socket's close (mark the seat isConnected=false)
## so the reclaim branch in handleJoin can see it. One retry, no backoff.
const RETRY_DELAY_SEC: float = 1.0

var ws: Node = null
var endpoint: String = "ws://localhost:2568"
var room_name: String = "nerdiclash"
## Stable per-install identity (wave-22): a random UUID generated on first
## launch, persisted to user://identity.cfg, and sent on every join_room +
## get_stats. The bridge keys match stats on it — displayName stays the
## display surface, so a name edit no longer forfeits history and two
## players who pick the same name stay separate records.
var identity: String = ""
## GameMode picked on the connect row (server/src/logic/modes.ts
## GAME_MODES) — sent on every join_room; a live room that disagrees
## answers MODE_MISMATCH.
var game_mode: String = "nerdiclash"
## Table size asked on a creating join (2–8). Live rooms ignore a mismatch.
var max_players: int = 2
## The mode echoed back in `joined` — the room's authoritative mode, which
## on a seat reclaim is whatever the room was created with regardless of
## the mode we sent (the bridge ignores mode on reclaim).
var confirmed_mode: String = ""
var display_name: String = ""
var _joined: bool = false
## True while the in-flight join_room carried a stored sessionId — set in
## _on_ws_connected, consumed by the "joined"/"error" branches.
var _rejoin_attempted: bool = false
## The one permitted auto-retry per connection sequence (T5 reconnect).
var _auto_retried: bool = false
## Set when ROOM_FULL was just surfaced — the bridge closes the socket
## right after, and the resulting disconnect must not clobber that
## distinct "seat gone" message with a generic drop notice.
var _room_full_notified: bool = false
## True while the socket was dialed by browse_rooms (a directory pull, no
## seat) — _on_ws_connected sends list_rooms instead of join_room. Cleared
## by connect_to_server, so a later Connect on the browsing socket joins.
var _browse_only: bool = false
## A browse_rooms dial that became a reclaim join (held seat creds) still
## owes the lobby its room_list — drained in the 'joined' branch.
var _want_room_list_after_join: bool = false


func _ready() -> void:
	identity = _load_or_create_identity()
	ws = RawWsClientScript.new()
	add_child(ws)
	ws.connect("connected", Callable(self, "_on_ws_connected"))
	ws.connect("disconnected", Callable(self, "_on_ws_disconnected"))
	ws.connect("state_received", Callable(self, "_on_ws_message"))
	ws.connect("connection_failed", Callable(self, "_on_ws_connection_failed"))


const IDENTITY_PATH: String = "user://identity.cfg"


## Read the persisted identity; mint and save a fresh UUID on first launch
## (or after a corrupt/missing file). ConfigFile keeps this writable on
## every export target — user:// is per-install by definition.
func _load_or_create_identity() -> String:
	var cfg := ConfigFile.new()
	if cfg.load(IDENTITY_PATH) == OK:
		var saved := String(cfg.get_value("identity", "uuid", ""))
		if saved != "":
			return saved
	var fresh := _generate_uuid()
	cfg.set_value("identity", "uuid", fresh)
	# Best-effort: a failed save only means the next launch mints a new id —
	# never block startup on it.
	cfg.save(IDENTITY_PATH)
	return fresh


## RFC-4122 v4 UUID from random bytes — Godot has no built-in UUID.
func _generate_uuid() -> String:
	var rng := RandomNumberGenerator.new()
	rng.randomize()
	var hex: PackedStringArray = []
	for i in 16:
		hex.append("%02x" % rng.randi_range(0, 255))
	var s := "".join(hex)
	# Version 4 (byte 6 high nibble = 0100) + variant 10xx (byte 8).
	s = s.substr(0, 12) + "4" + s.substr(13, 3) + "8" + s.substr(17)
	return "%s-%s-%s-%s-%s" % [
		s.substr(0, 8), s.substr(8, 4), s.substr(12, 4), s.substr(16, 4), s.substr(20, 12)]


func connect_to_server(url: String, name_hint: String = "", room_hint: String = "", mode_hint: String = "", max_players_hint: int = 2) -> void:
	## Seated already: ignore — re-joining would ROOM_FULL against our own
	## still-held seat (the bridge keeps it token-reclaimable) and the error
	## path would wipe the reclaim credentials, orphaning the seat forever.
	if _joined:
		return
	endpoint = url
	display_name = name_hint
	## Blank keeps the bridge default ("nerdiclash") — room names are
	## [a-zA-Z0-9_-]{1,32} and each is an isolated game (wave-11 T1).
	room_name = room_hint if room_hint != "" else "nerdiclash"
	max_players = clampi(max_players_hint, 2, 8)
	## Same convention for the GameMode (wave-13 M1): missing/empty is the
	## v1 default; invalid values are INVALID_PAYLOAD server-side.
	game_mode = mode_hint if mode_hint != "" else "nerdiclash"
	confirmed_mode = ""
	_joined = false
	_auto_retried = false
	_room_full_notified = false
	_browse_only = false
	if ws.peer.get_ready_state() == WebSocketPeer.STATE_OPEN:
		## Socket already up (a directory browse is live) — 'connected' will
		## not fire again, so join on it directly.
		_send_join()
		return
	var err: int = ws.connect_to(url)
	if err != OK:
		emit_signal("error", "ERR_CONNECT", "Failed to start connection to %s" % url)


## Dial (or reuse) the endpoint purely to fetch the room directory — no
## seat is taken. On a live socket this just re-asks; a joined socket keeps
## its seat and still gets an answer (the bridge treats list_rooms as
## lobby-level either way), so _browse_only is left untouched then.
func browse_rooms(url: String) -> void:
	endpoint = url
	var state: int = ws.peer.get_ready_state()
	if state == WebSocketPeer.STATE_OPEN:
		if not _joined:
			_browse_only = true
		send_list_rooms()
		return
	## A CONNECTING peer already has a purpose — a Connect join-dial or an
	## earlier browse — so a Refresh mid-dial leaves _browse_only alone.
	if state == WebSocketPeer.STATE_CONNECTING:
		return
	## Held seat creds outrank the browse: if a reconnect is owed (creds held,
	## not joined — e.g. a pending auto-retry this dial satisfies), the next
	## open must send the reclaim join, not list_rooms. The room list still
	## arrives — _want_room_list_after_join re-sends it after 'joined'.
	_want_room_list_after_join = GameModel.local_session_id != ""
	_browse_only = not _want_room_list_after_join
	var err: int = ws.connect_to(url)
	if err != OK:
		emit_signal("error", "ERR_CONNECT", "Failed to start connection to %s" % url)


func _on_ws_connected() -> void:
	if _browse_only:
		send_list_rooms()
		return
	_send_join()


func _send_join() -> void:
	var join_msg: Dictionary = {"type": "join_room", "room": room_name, "mode": game_mode, "maxPlayers": max_players}
	if display_name != "":
		join_msg["displayName"] = display_name
	## The stable stats key — displayName above is only the display surface.
	if identity != "":
		join_msg["identity"] = identity
	## Seat reclaim (T5 + wave-10 T3): a held sessionId + reconnectToken
	## always ride along on join_room, so both the auto-retry and a manual
	## Connect act as "Reconnect". The bridge falls through to a fresh join
	## when the seat is gone.
	_rejoin_attempted = GameModel.local_session_id != ""
	if _rejoin_attempted:
		join_msg["sessionId"] = GameModel.local_session_id
		join_msg["reconnectToken"] = GameModel.local_reconnect_token
	if OS.is_debug_build():
		print("[ConnectionManager] join_room: ", join_msg)
	ws.send_json(join_msg)


func _on_ws_disconnected() -> void:
	## Transient drop: keep GameModel.state and local_session_id — the
	## bridge marks the seat isConnected=false but holds it, and resumed
	## snapshots resync the UI. GameModel.reset() is reserved for a fresh
	## seat (see the "joined" branch).
	_joined = false
	if _room_full_notified:
		_room_full_notified = false
		return
	## Auto-retry only when there's a seat worth reclaiming — after a
	## voluntary left_room (creds cleared) or a never-joined drop, redialing
	## would just mint an unplanned fresh seat or burn a retry into a
	## room that was never ours.
	if not _auto_retried and GameModel.local_session_id != "":
		_auto_retried = true
		emit_signal("error", "ERR_DISCONNECTED", "Connection lost — retrying…")
		get_tree().create_timer(RETRY_DELAY_SEC).timeout.connect(_retry_connect)
	else:
		emit_signal("error", "ERR_DISCONNECTED", "Connection lost — press Connect to rejoin")


## The single auto-retry after a drop. Re-dials the same endpoint; the held
## sessionId makes _on_ws_connected send a reclaim join. RawWsClient
## dedupes the dial if a manual Connect already re-connected within the
## delay window.
func _retry_connect() -> void:
	if _joined:
		return
	var err: int = ws.connect_to(endpoint)
	if err != OK:
		emit_signal("error", "ERR_CONNECT", "Reconnect failed — press Connect to rejoin")


func _on_ws_connection_failed(reason: String) -> void:
	_joined = false
	emit_signal("error", "ERR_CONNECT_FAILED", "Could not connect to %s: %s" % [endpoint, reason])


func _on_ws_message(data: Dictionary) -> void:
	var msg_type: String = String(data.get("type", ""))
	match msg_type:
		"joined":
			var new_session_id: String = String(data.get("sessionId", ""))
			var seat_reclaimed: bool = new_session_id != "" and new_session_id == GameModel.local_session_id
			if not seat_reclaimed:
				## Fresh seat — first join, or the held sessionId was not a
				## disconnected seat and the bridge fell through to a new
				## join (old game torn down). Drop the dead game's state.
				if _rejoin_attempted:
					emit_signal("error", "SEAT_GONE", "Previous game is gone — joined a new room")
				GameModel.reset()
			_rejoin_attempted = false
			_auto_retried = false
			_joined = true
			GameModel.local_session_id = new_session_id
			GameModel.local_reconnect_token = String(data.get("reconnectToken", ""))
			## The room this seat lives in — ROOM_FULL scoping below keys off
			## it so a full OTHER room can't wipe these credentials.
			GameModel.local_room = room_name
			## `joined.mode` echo confirms the room's mode — on a reclaim
			## this is the seat's mode, not necessarily what we asked for.
			confirmed_mode = String(data.get("mode", game_mode))
			emit_signal("connected", String(data.get("role", "")))
			## A browse_rooms dial that turned into a reclaim join still owes
			## the lobby its directory refresh.
			if _want_room_list_after_join:
				_want_room_list_after_join = false
				send_list_rooms()
		"state_snapshot":
			GameModel.state = data.get("state", {})
			emit_signal("state_changed", GameModel.state)
		"game_over":
			## Dedicated GameOverSchema frame (wave-8 T5): lands ahead of the
			## next 100ms snapshot, so patch the model and re-render now.
			## Guarded on phase — if a snapshot already showed gameOver the
			## overlay is up and re-emitting state_changed would be a no-op
			## anyway (game.gd _render_game_over only flips visibility).
			if String(GameModel.state.get("phase", "")) != "gameOver":
				GameModel.state["phase"] = "gameOver"
				GameModel.state["winner"] = data.get("winnerId")
				GameModel.state["winReason"] = data.get("winReason")
				emit_signal("state_changed", GameModel.state)
		"game_event":
			## Rematch votes ride the event stream only — snapshots never
			## carry them (json-bridge voteRematch), so the opponent's vote
			## is surfaced here as a notice. auto_draw (wave-15) is likewise
			## event-only. match_event fans EVERY game_event out to the
			## match feed first; the dedicated signals stay for the UI that
			## reacts to them.
			var event_name: String = String(data.get("event", ""))
			var actor_id: String = String(data.get("actorId", ""))
			var raw_details: Variant = data.get("details", {})
			var event_details: Dictionary = raw_details if raw_details is Dictionary else {}
			emit_signal("match_event", event_name, actor_id, event_details)
			if event_name == "rematch" and actor_id != GameModel.local_session_id:
				emit_signal("rematch_offered", actor_id)
			elif event_name == "auto_draw":
				emit_signal("auto_drawn", actor_id)
		"room_list":
			emit_signal("room_listed", data.get("rooms", []))
		"stats":
			emit_signal("stats_received", data)
		"left_room":
			## Voluntary unseat (wave-12 T2): exactly a drop server-side,
			## but the socket lives on for the lobby. Unlike a transient
			## drop we DO clear seat credentials — the user chose to
			## leave, so a later join must not silently reclaim.
			_joined = false
			GameModel.reset()
			emit_signal("room_left")
		"error":
			var code: String = String(data.get("code", "UNKNOWN"))
			var message: String = String(data.get("message", ""))
			if code == "ROOM_FULL":
				## A reclaim join that still gets ROOM_FULL means the seat
				## is truly gone (or never ours). But tokens are room-scoped:
				## only drop the creds when the full room IS the seat's room —
				## a different room answering ROOM_FULL must not orphan a
				## still-reclaimable seat elsewhere.
				if room_name == GameModel.local_room or GameModel.local_room == "":
					GameModel.local_session_id = ""
					GameModel.local_reconnect_token = ""
					GameModel.local_room = ""
				_room_full_notified = true
				message = "Room full / seat gone — try again once a seat frees up"
			emit_signal("error", code, message)
		"ack":
			pass
		_:
			if OS.is_debug_build():
				print("[ConnectionManager] ignoring unhandled message type: ", msg_type)


## Central outbound intent sender (T20). Every `room.send` / `peer.send_text`
## call in the project MUST go through this function — no scattered network
## calls anywhere else.
func send_intent(kind: String, payload: Dictionary = {}) -> void:
	if not _joined:
		emit_signal("error", "ERR_NOT_JOINED", "Cannot send intent before joining")
		return
	var msg: Dictionary = payload.duplicate()
	msg["type"] = kind
	ws.send_json(msg)


## list_rooms is lobby-level — the bridge answers any connected socket,
## seated or not — so it bypasses send_intent's _joined gate by design.
## RawWsClient.send_json itself no-ops when the peer isn't open.
func send_list_rooms() -> void:
	ws.send_json({"type": "list_rooms"})


## get_stats is lobby-level like list_rooms — any open socket may ask, no
## seat required. The stored identity always rides along: the bridge
## resolves it before `name`, so a returning player sees their own record
## regardless of what the name field currently says. `name` stays the
## legacy lookup key for identity-less records.
func send_stats_request(name: String = "") -> void:
	var msg: Dictionary = {"type": "get_stats"}
	if name != "":
		msg["name"] = name
	if identity != "":
		msg["identity"] = identity
	ws.send_json(msg)


func is_connected_to_room() -> bool:
	return _joined
