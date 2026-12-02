## GameModel — autoload singleton.
##
## Plain-Dictionary mirror of the server's GameRoomState (see
## server/src/state/schema.ts). Populated ONLY by
## ConnectionManager._on_state_change(); every other script treats this as
## read-only.
##
## Field names below mirror the server schema exactly (camelCase, matching
## the @type() property names) so downstream code can do:
##   GameModel.state.players["p1"].hp10
##   GameModel.state.phase
##
## Wave-10 T6 added server-computed advisory flags on the local player's own
## snapshot entry: `evalLegal` (own play turn + live board + Anchor + Eval
## card held) and `drawsRemaining` (2 during the own draw step, else 0). They
## gate UI buttons only — the server still validates every intent — and are
## never present on the opponent's entry (they encode private hand contents).

extends Node

## Raw mirror of the last-received state_snapshot payload's `state` field.
## Shape: { phase, currentTurnPlayerId, turnDeadline, pendingTriggerId,
##          defenseResponseUsed, forceEvalRequested, turnIndex, roundNumber,
##          winner, players: { [sessionId]: PlayerDict }, deckCounts: {...},
##          consecutive_no_eval_turns, global_no_eval_turns }
var state: Dictionary = {}

## This client's own session id, set by ConnectionManager on "joined".
## Survives a transient disconnect so a rejoin can reclaim the seat
## (wave-7 T5); cleared only here in reset() — called on a fresh seat,
## on a voluntary leave_room ("left_room"), or when a reclaim is
## rejected with ROOM_FULL.
var local_session_id: String = ""

## Seat-ownership proof issued inside "joined" (wave-10 T3). The bridge
## requires sessionId + reconnectToken together to reclaim a disconnected
## seat — sessionIds alone are sequential and guessable. Same lifecycle as
## local_session_id.
var local_reconnect_token: String = ""

## The room the held seat belongs to — recorded on 'joined' so a ROOM_FULL
## answered by a DIFFERENT room's join doesn't wipe this room's credentials
## (reconnect tokens are room-scoped server-side).
var local_room: String = ""

## Selected variable-value card id (chosen in hand before an eval_function
## or force_eval intent is sent). Cleared after an intent is sent or the
## selection is toggled off. Owned/mutated only by MainGame/CardButton flow,
## never written by ConnectionManager.
var selected_variable_value_card_id: String = ""

## Selected number-factor card id (Prime/Irrational hand cards bound into an
## offensive play_card as numberFactorCardIds). Same ownership/lifecycle as
## selected_variable_value_card_id.
var selected_factor_card_id: String = ""


func reset() -> void:
	state = {}
	local_session_id = ""
	local_reconnect_token = ""
	local_room = ""
	selected_variable_value_card_id = ""
	selected_factor_card_id = ""


func local_player() -> Dictionary:
	var players: Dictionary = state.get("players", {})
	return players.get(local_session_id, {})


func opponent_player() -> Dictionary:
	var others: Array = opponent_players()
	if others.is_empty():
		return {}
	return others[0]


## Other seats, clockwise from the local player in sorted session-id
## order (join order for json-N ids). Empty when this client is alone.
func opponent_players() -> Array:
	var out: Array = []
	var players: Dictionary = state.get("players", {})
	for session_id in opponent_ids():
		var player: Variant = players.get(session_id, {})
		if player is Dictionary:
			out.append(player)
	return out


func opponent_ids() -> Array:
	var ids: Array = []
	var players: Dictionary = state.get("players", {})
	for session_id in players.keys():
		ids.append(String(session_id))
	ids.sort()
	if local_session_id == "" or not ids.has(local_session_id):
		var others: Array = []
		for session_id in ids:
			if session_id != local_session_id:
				others.append(session_id)
		return others
	var local_i: int = ids.find(local_session_id)
	var ordered: Array = []
	for i in range(1, ids.size()):
		ordered.append(ids[(local_i + i) % ids.size()])
	return ordered


func player_by_session(session_id: String) -> Dictionary:
	if session_id == "":
		return {}
	var player: Variant = state.get("players", {}).get(session_id, {})
	return player if player is Dictionary else {}


func is_local_turn() -> bool:
	return state.get("currentTurnPlayerId", "") == local_session_id and local_session_id != ""
