## Game — host for the lobby screen and the match table.
##
## Wires Lobby.tscn and Table.tscn to the autoloads (ConnectionManager,
## GameModel). Widgets live in those scenes. Clicks still leave through
## ConnectionManager.send_intent. This script does not rename PlayerPanel
## nodes or invent a second snapshot store.
##
## Render rule: every `.text` / `.visible` / `.disabled` value here is
## derived from GameModel.state (itself populated only by
## ConnectionManager on state_changed). No optimistic mutation of
## GameModel happens anywhere in this file.

extends Node2D

@onready var lobby: Control = $CanvasLayer/Lobby
@onready var table: Control = $CanvasLayer/Table
@onready var _playmat: ColorRect = $CanvasLayer/Background

@onready var ip_line_edit: LineEdit = $CanvasLayer/Lobby/Margin/Column/ServerRow/IpLineEdit
@onready var connect_button: Button = $CanvasLayer/Lobby/Margin/Column/ButtonRow/ConnectButton
@onready var status_label: Label = $CanvasLayer/Lobby/Margin/Column/StatusLabel

@onready var turn_phase_label: Label = $CanvasLayer/Table/Shell/TopBar/TurnPhaseLabel
@onready var turn_owner_label: Label = $CanvasLayer/Table/Shell/TopBar/TurnOwnerLabel

@onready var construction_panel: PanelContainer = $CanvasLayer/Table/Shell/Main/Center/ConstructionPanel
@onready var construction_countdown: Label = $CanvasLayer/Table/Shell/Main/Center/ConstructionPanel/ConstructionInner/ConstructionCountdown
@onready var construction_empty: Label = $CanvasLayer/Table/Shell/Main/Center/ConstructionPanel/ConstructionInner/ConstructionEmpty
@onready var board_list_vbox: VBoxContainer = $CanvasLayer/Table/Shell/Main/Center/ConstructionPanel/ConstructionInner/BoardListVBox

@onready var game_over_overlay: ColorRect = $CanvasLayer/GameOverOverlay
@onready var game_over_result: Label = $CanvasLayer/GameOverOverlay/GameOverCenter/GameOverBox/GameOverVBox/GameOverResult
@onready var game_over_detail: Label = $CanvasLayer/GameOverOverlay/GameOverCenter/GameOverBox/GameOverVBox/GameOverDetail
@onready var game_over_vbox: VBoxContainer = $CanvasLayer/GameOverOverlay/GameOverCenter/GameOverBox/GameOverVBox

@onready var opponent_panel: PlayerPanel = $CanvasLayer/Table/Shell/Main/ColOpp/OpponentPanel
@onready var local_panel: PlayerPanel = $CanvasLayer/Table/Shell/RailBar/LocalPanel

@onready var hand_vbox: Control = $CanvasLayer/Table/Shell/RailBar/HandVBox

@onready var draw_fcc_button: Button = $CanvasLayer/Table/Shell/RailBar/DeckButtons/DrawButtonRow/DrawFCCButton
@onready var draw_number_button: Button = $CanvasLayer/Table/Shell/RailBar/DeckButtons/DrawButtonRow/DrawNumberButton
@onready var draw_action_button: Button = $CanvasLayer/Table/Shell/RailBar/DeckButtons/DrawButtonRow/DrawActionButton
@onready var deck_count_label: Label = $CanvasLayer/Table/Shell/RailBar/DeckButtons/DrawMetaRow/DeckCountLabel
@onready var deck_buttons: VBoxContainer = $CanvasLayer/Table/Shell/RailBar/DeckButtons

@onready var action_buttons: HBoxContainer = $CanvasLayer/Table/Shell/RailBar/Cmds/ActionButtons
@onready var end_turn_button: Button = $CanvasLayer/Table/Shell/RailBar/Cmds/ActionButtons/ActionColumn/EndTurnButton
@onready var evaluate_button: Button = $CanvasLayer/Table/Shell/RailBar/Cmds/ActionButtons/ActionColumn/EvaluateButton

@onready var error_modal: Panel = $CanvasLayer/Table/Shell/Main/Center/ErrorModal
@onready var error_label: Label = $CanvasLayer/Table/Shell/Main/Center/ErrorModal/ErrorLabel
@onready var error_dismiss_timer: Timer = $CanvasLayer/Table/Shell/Main/Center/ErrorModal/ErrorDismissTimer

@onready var _room_line_edit: LineEdit = $CanvasLayer/Lobby/Margin/Column/IdentityRow/RoomLineEdit
@onready var _name_line_edit: LineEdit = $CanvasLayer/Lobby/Margin/Column/IdentityRow/NameLineEdit
@onready var _mode_option_button: OptionButton = $CanvasLayer/Lobby/Margin/Column/IdentityRow/ModeOption
@onready var _seats_option_button: OptionButton = $CanvasLayer/Lobby/Margin/Column/IdentityRow/SeatsOption
@onready var _refresh_rooms_button: Button = $CanvasLayer/Lobby/Margin/Column/ButtonRow/RefreshRoomsButton
@onready var _leave_button: Button = $CanvasLayer/Table/Shell/TopBar/LeaveButton
@onready var _rooms_vbox: VBoxContainer = $CanvasLayer/Lobby/Margin/Column/RoomsVBox
@onready var _stats_label: Label = $CanvasLayer/Lobby/Margin/Column/StatsLabel
@onready var _table_status: Label = $CanvasLayer/Table/Shell/TopBar/TableStatus
@onready var _mode_badge_label: Label = $CanvasLayer/Table/Shell/TopBar/ModeBadge
var _turn_hint_label: RichTextLabel
@onready var _match_status_label: Label = $CanvasLayer/Table/Shell/Main/Center/MatchStatus
@onready var _defense_center: CenterContainer = $CanvasLayer/Table/DefenseCenter
@onready var _defense_dim: ColorRect = $CanvasLayer/Table/DefenseDim
@onready var _defense_banner: PanelContainer = $CanvasLayer/Table/DefenseCenter/DefenseBanner
@onready var _defense_label: Label = $CanvasLayer/Table/DefenseCenter/DefenseBanner/DefenseCol/DefenseRow/DefenseLabel
@onready var _defense_pass_button: Button = $CanvasLayer/Table/DefenseCenter/DefenseBanner/DefenseCol/DefenseRow/DefensePassButton
@onready var _negate_button: Button = $CanvasLayer/Table/DefenseCenter/DefenseBanner/DefenseCol/DefenseRow/NegateButton
@onready var _event_feed: PanelContainer = $CanvasLayer/Table/Shell/Main/ColAct/EventFeed
@onready var _event_feed_label: Label = $CanvasLayer/Table/Shell/Main/ColAct/EventFeed/EventFeedLabel
@onready var _card_inspector: PanelContainer = $CanvasLayer/Table/CardInspector
@onready var _inspector_sigil: Label = $CanvasLayer/Table/CardInspector/InspectorBox/InspectorSigil
@onready var _inspector_name: Label = $CanvasLayer/Table/CardInspector/InspectorBox/InspectorName
@onready var _inspector_meta: Label = $CanvasLayer/Table/CardInspector/InspectorBox/InspectorMeta
@onready var _inspector_effect: Label = $CanvasLayer/Table/CardInspector/InspectorBox/InspectorEffect
@onready var _inspector_hint: Label = $CanvasLayer/Table/CardInspector/InspectorBox/InspectorHint
@onready var _hand_rail: ColorRect = $CanvasLayer/Table/ChromeRail
@onready var _waiting_center: CenterContainer = $CanvasLayer/Table/WaitingCenter
@onready var _waiting_room_label: Label = $CanvasLayer/Table/WaitingCenter/WaitingPanel/WaitingBox/WaitingRoom
@onready var _waiting_player_label: Label = $CanvasLayer/Table/WaitingCenter/WaitingPanel/WaitingBox/WaitingPlayer
@onready var _window_button: Button = $CanvasLayer/Table/Shell/TopBar/WindowButton
@onready var _anchor_slot: PanelContainer = $CanvasLayer/Table/Shell/RailBar/Cmds/ActionButtons/AnchorSlot
@onready var _anchor_slot_label: Label = $CanvasLayer/Table/Shell/RailBar/Cmds/ActionButtons/AnchorSlot/AnchorSlotLabel
@onready var _quiet_clock: ProgressBar = $CanvasLayer/Table/Shell/TopBar/QuietClock
@onready var _quiet_clock_label: Label = $CanvasLayer/Table/Shell/TopBar/QuietClockLabel
@onready var _pick_cancel: Button = $CanvasLayer/Table/Shell/TopBar/PickCancel
@onready var _target_bar: PanelContainer = $CanvasLayer/Table/Shell/Main/Center/TargetBar
@onready var _target_label: Label = $CanvasLayer/Table/Shell/Main/Center/TargetBar/TargetRow/TargetLabel
@onready var _target_options: HBoxContainer = $CanvasLayer/Table/Shell/Main/Center/TargetBar/TargetRow/TargetOptions
@onready var _target_cancel: Button = $CanvasLayer/Table/Shell/Main/Center/TargetBar/TargetRow/TargetCancel
@onready var _draw_countdown_label: Label = $CanvasLayer/Table/Shell/RailBar/DeckButtons/DrawMetaRow/DrawCountdown
@onready var _draw_hint_label: Label = $CanvasLayer/Table/Shell/RailBar/DeckButtons/DrawMetaRow/DrawHint
@onready var _play_countdown_label: Label = $CanvasLayer/Table/Shell/RailBar/Cmds/ActionButtons/ActionColumn/PlayCountdown
@onready var _isolation_badge_local: Label = $CanvasLayer/Table/Shell/RailBar/LocalPanel/Card/CardInner/Hero/IsolationBadge
@onready var _isolation_badge_opponent: Label = $CanvasLayer/Table/Shell/Main/ColOpp/OpponentPanel/Card/CardInner/Hero/IsolationBadge
var _hp_delta_local: Label
var _hp_delta_opponent: Label
var _hp_delta_by_sid: Dictionary = {}
@onready var _rematch_button: Button = $CanvasLayer/GameOverOverlay/GameOverCenter/GameOverBox/GameOverVBox/RematchButton

const CardButtonScript = preload("res://scripts/CardButton.gd")

## Friendly display text for each server phase string. Keys are the exact
## lowercase phase strings emitted by the server FSM.
const PHASE_LABELS: Dictionary = {
	"waiting": "Waiting",
	"construction": "Construction",
	"draw": "Draw",
	"play": "Play",
	"defense": "Defense",
	"resolution": "Resolution",
	"gameOver": "Game Over",
}

## Max expression length accepted by the server (BuildFunctionSchema).
const MAX_EXPRESSION_LEN: int = 500

## Same order as server logic/boards.ts ADD_BOARD_DOMAIN_PREFERENCE.
## Chips only offer a space the player does not already have; the server
## still rejects anything the card does not grant.
const ADD_BOARD_DOMAINS: PackedStringArray = ["vector", "matrix", "trig", "exp", "log", "rational", "poly"]

## Dark-chalkboard accent per phase — tints the phase banner so the current
## phase is legible at a glance (see nerdcard-ui-theme memory). Keys match the
## server FSM phase strings exactly.
const PHASE_COLORS: Dictionary = {
	"waiting": Color(0.4, 0.467, 0.533),
	"construction": Color(1, 0.667, 0.133),
	"draw": Color(0.267, 0.533, 1),
	"play": Color(0.133, 0.8, 0.4),
	"defense": Color(1, 0.533, 0.267),
	"resolution": Color(0.627, 0.4, 1),
	"gameOver": Color(1, 0.2, 0.267),
}
const PHASE_DEFAULT_COLOR: Color = Color(0.878, 0.878, 0.878)

## Human-readable labels for the server's winReason strings (see
## GameOverSchema in server/src/shared/messages.ts).
const WIN_REASON_LABELS: Dictionary = {
	"hp_zero": "HP depleted",
	"variable_isolation": "Variable isolation",
	"force_eval_domination": "Force-eval domination",
	"singular_board": "Board destroyed",
	"undefined_integral_loss": "Undefined evaluation",
	"abandoned": "Game abandoned",
	"stalled": "Stalled draw",
}

## Mode picker entries in OptionButton order — display label ↔ wire
## GameMode value (server/src/logic/modes.ts GAME_MODES). The wire value
## rides as item metadata.
const MODE_OPTIONS: Array = [
	{"label": "NerdiClash", "value": "nerdiclash"},
	{"label": "Variable Isolation", "value": "variable_isolation"},
	{"label": "Classic Clash", "value": "classic_clash"},
]

## Wire GameMode → display label (HUD badge, status line, room rows).
const MODE_LABELS: Dictionary = {
	"nerdiclash": "NerdiClash",
	"variable_isolation": "Variable Isolation",
	"classic_clash": "Classic Clash",
}

## Base captions for the three draw buttons. First click arms a deck; the
## second click sends draw_cards totaling 2. Armed-state captions are
## rebuilt in _update_draw_button_labels so the first click is not silent.
const DECK_BUTTON_BASE_TEXT: Dictionary = {
	"fcc": "ƒ\nFCC",
	"number": "n\nNUM",
	"action": "§\nACT",
}

const FEED_MAX_LINES: int = 5
const DECK_DISPLAY_NAME: Dictionary = {
	"fcc": "FCC",
	"number": "Number",
	"action": "Action",
}

## One line under the phase name before the match starts.
const FIRST_MATCH_HINT: String = "Build x + y, draw Evaluate from the action deck, pin an Anchor, then press Evaluate. Drag cards onto the board."

const SEAT_TEAL: Color = Color(0.18, 0.66, 0.6)
const SEAT_RUST: Color = Color(0.78, 0.4, 0.26)

## Shared palette tokens reused by the dynamically-built construction rows.
const MATH_GREEN: Color = Color(0, 1, 0.533)
const TEXT_DIM: Color = Color(0.604, 0.604, 0.69)

## HP-delta floater styling (wave-14 T4): gains reuse math green, losses
## reuse PlayerPanel's low-HP red.
const HP_LOSS_RED: Color = Color(1, 0.2, 0.267)
const HP_DELTA_HOLD_SEC: float = 0.5
const HP_DELTA_FADE_SEC: float = 0.9

## Phase-change flash on TurnPhaseLabel (wave-14 T4): over-brighten, then
## settle back so the PHASE_COLORS entry shows through again. Rides
## self_modulate — NOT the font_color override — because _render_from_model
## rewrites font_color on every 100ms snapshot and would stomp a color
## tween mid-flight.
const PHASE_FLASH_COLOR: Color = Color(2.4, 2.4, 2.4)
const PHASE_FLASH_SEC: float = 0.6

## Identifier tokens that are functions/constants, not variables — used by
## _expression_variables to list a board's variables (composition plays and
## the Variable Isolation strike pick).
const RESERVED_EXPR_NAMES: Array = [
	"exp", "ln", "log", "log2", "log10", "sin", "cos", "tan", "cot", "sec",
	"csc", "asin", "acos", "atan", "sqrt", "abs", "min", "max", "mod",
	"pi", "e", "phi", "tau", "i",
]

var _local_role: String = ""

## Deck armed by a first draw-button click. A second click on the same deck
## draws 2 from it; a click on a different deck splits 1+1. Cleared after
## the draw_cards intent is sent and on every phase change.
var _armed_deck: String = ""
## Card staged in the paper tray. Confirm calls _stage_confirm. The server
## still owns the rules — the tray only delays the existing intent.
var _staged_card_id := ""
var _stage_confirm := Callable()
var _pending_force_eval := false

## Phase seen by the previous state_changed. Snapshots stream every 100ms,
## so _armed_deck must reset on phase changes only — not per snapshot.
var _last_phase: String = ""
var _waiting_shown := false

## Lobby, banners, feed, and badges live in game.tscn. _prev_hp10_* tracks
## the last rendered HP per panel — null until a populated player first
## renders, so the first snapshot never flashes a delta. Isolation timers
## are {sessionId: turnsLeft} on the snapshot root.
var _hp_delta_tweens: Dictionary = {}  # Label -> Tween (active fade)
var _prev_hp10_local: Variant = null
var _prev_hp10_opponent: Variant = null
var _prev_hp10_by_sid: Dictionary = {}

## Last-N match events (plays, draws, evals). Errors stay on ErrorModal.
var _feed_lines: Array[String] = []

## Active phase-flash tween on TurnPhaseLabel (see PHASE_FLASH_* above).
var _phase_flash_tween: Tween = null

## True while a join carrying our held seat credentials is in flight —
## mirrors ConnectionManager._rejoin_attempted (every join while
## GameModel.local_session_id is non-empty carries sessionId +
## reconnectToken, whether a manual Connect or the ~1s auto-retry after a
## drop). Lets the status line say "Reconnecting…"/"Seat reclaimed"
## instead of a bare "Connected".
var _reconnect_pending: bool = false

## Rematch votes ride the game_event stream, not snapshots, so the
## opponent's vote is a flag set by ConnectionManager.rematch_offered.
## Both flags reset when the phase leaves gameOver.
var _rematch_voted: bool = false
var _opponent_wants_rematch: bool = false
## Edge-gate for the game-over sting (the overlay re-renders every snapshot).
var _game_over_stung: bool = false
## Set when a stalling force-eval event arrives. The snapshot that follows
## may already have reset the quiet counter, so the overlay cannot read the
## cause from state. Cleared once a later turn starts, or on a new match.
var _stalling_showdown: bool = false
var _stalling_turn: int = -1

## boardIds whose Build button was pressed and is awaiting a server state
## update. Cleared on every state_changed (send_intent is fire-and-forget;
## the next snapshot is the acknowledgement). Kept so a rapid double-render
## before the next snapshot does not re-enable an in-flight button.
var _pending_build_board_ids: Dictionary = {}

## Targeting bar — a mode-agnostic multi-step pick (board(s), then
## variable). The nodes live in game.tscn. Two flows share it:
##  * "vi_strike" (variable_isolation mode only): derivative/limit may
##    strike an OPPONENT board (server modes.ts offensiveTargeting
##    overlay) — one board pick over every active board on the table,
##    then `variable` picks the surviving variable.
##  * "composition" (any mode): two board picks over OUR OWN active
##    boards — outer first, then inner — then the outer board's variable.
## Pick-in-flight state: the flow ("", "vi_strike", or "composition"), the
## clicked card, its cardType (feeds the label's keep/strip wording), the
## picked board candidates (_target_outer is the VI strike target / the
## composition outer board, _target_inner the composition inner — {} while
## that step is unmade), and a signature of the rendered board buttons so
## a 10 Hz snapshot rebuilds them only when the candidate set changed.
var _target_flow: String = ""
var _target_card_id: String = ""
var _target_card_type: String = ""
var _target_outer: Dictionary = {}
var _target_inner: Dictionary = {}
var _target_pick_sig: String = ""
## Bounded Flux: number-card ids picked as lower/upper bounds (never spent).
var _bound_lower_id: String = ""
var _bound_upper_id: String = ""
## Limit Break: number/anchor used only as the specified approach point
## (never spent). Empty means the built-in → 0 option.
var _approach_card_id: String = ""

## Deck whose second click just asked for cards. New hand faces fly from it.
var _fly_deck: String = ""
## card id -> deck name, filled from draw_cards so a split draw leaves each pile.
var _fly_from: Dictionary = {}
## Board an attack named, shaken when the hit actually lands.
var _pending_hit_board := ""
## Next hand-card fly lands on the board that play_card just named.
var _play_land := Vector2.ZERO
var _play_land_valid := false
var _play_land_accent := Color(0.78, 0.64, 0.34)
## Showdown opened on force_eval; settled when the next snapshot names the result.
var _showdown: Dictionary = {}
## VI stalling soft-wipe: erase papers whose expression the server just blanked.
var _soft_wipe := false
## "REBUILT" while the next play-phase snapshot should float that word.
var _build_word := ""
## Rising edge of artifactTheoremActive. The ward command emits no event.
var _ward_seen_local := false
var _ward_seen_opp := false
var _ward_seen_by_sid: Dictionary = {}
var _ward_ready := false
## True after the first hand render, so the opening Anchors do not fly in.
var _hand_primed: bool = false
var _defense_dim_on: bool = false
var _dim_tween: Tween = null
var _defense_pop: Tween = null
var _inspector_card_id: String = ""
## Last opponent play_card name, used as the defense sheet "Incoming: X".
var _incoming_attack_name: String = ""


func _ready() -> void:
	ConnectionManager.connect("connected", Callable(self, "_on_connected"))
	ConnectionManager.connect("state_changed", Callable(self, "_on_state_changed"))
	ConnectionManager.connect("error", Callable(self, "_on_connection_error"))
	ConnectionManager.connect("rematch_offered", Callable(self, "_on_rematch_offered"))
	ConnectionManager.connect("room_listed", Callable(self, "_on_room_listed"))
	ConnectionManager.connect("stats_received", Callable(self, "_on_stats_received"))
	ConnectionManager.connect("room_left", Callable(self, "_on_room_left"))
	ConnectionManager.connect("auto_drawn", Callable(self, "_on_auto_drawn"))
	ConnectionManager.connect("match_event", Callable(self, "_on_match_event"))
	connect_button.pressed.connect(_on_connect_button_pressed)
	_refresh_rooms_button.pressed.connect(_on_refresh_rooms_pressed)
	_leave_button.pressed.connect(_on_leave_pressed)
	_window_button.pressed.connect(_toggle_fullscreen)
	_defense_pass_button.pressed.connect(_on_defense_pass_pressed)
	_negate_button.pressed.connect(_on_defense_negate_pressed)
	_target_cancel.pressed.connect(_cancel_target_flow)
	_pick_cancel.pressed.connect(_cancel_target_flow)
	local_panel.plate_submitted.connect(_on_plate_submitted)
	if table.has_signal("construction_submitted"):
		table.construction_submitted.connect(_on_plate_submitted)
	if table.has_signal("defense_card_picked"):
		table.defense_card_picked.connect(_on_defense_card_picked)
	if table.has_signal("tray_confirmed"):
		table.tray_confirmed.connect(_on_tray_confirmed)
	if table.has_signal("tray_cancelled"):
		table.tray_cancelled.connect(_on_tray_cancelled)
	if table.has_signal("anchor_chosen"):
		table.anchor_chosen.connect(_on_anchor_chosen)
	if table.has_signal("anchors_closed"):
		table.anchors_closed.connect(_on_anchors_closed)
	if table.has_signal("cinema_closed"):
		table.cinema_closed.connect(_on_cinema_closed)
	_bind_moved_labels()
	local_panel.plate_picked.connect(_on_plate_picked)
	opponent_panel.plate_picked.connect(_on_plate_picked)
	local_panel.letter_picked.connect(_on_letter_picked)
	opponent_panel.letter_picked.connect(_on_letter_picked)
	_style_quiet_clock()
	_dress_chrome()
	_arm_drop_pads()
	local_panel.drop_zone = "self"
	opponent_panel.drop_zone = "opp"
	opponent_panel.set_hero_on_right(true)
	draw_fcc_button.pressed.connect(_on_draw_fcc_pressed)
	draw_number_button.pressed.connect(_on_draw_number_pressed)
	draw_action_button.pressed.connect(_on_draw_action_pressed)
	end_turn_button.pressed.connect(_on_end_turn_pressed)
	evaluate_button.pressed.connect(_on_evaluate_pressed)
	_rematch_button.pressed.connect(_on_rematch_pressed)
	error_dismiss_timer.timeout.connect(_on_error_dismiss_timeout)
	_ensure_mode_options()
	_ensure_seats_options()
	_room_line_edit.text = ConnectionManager.room_name
	_render_from_model()


## Lobby before a seat exists. The table stays up through a drop while the
## seat id is still held, so a reconnect does not flash back to the form.
func _apply_screen() -> void:
	var seated := ConnectionManager.is_connected_to_room() or GameModel.local_session_id != ""
	lobby.visible = not seated
	table.visible = seated
	if not seated:
		_table_status.visible = false


## Lobby keeps the full line. The table only repeats a drop or a rejection,
## so a match never shows the server URL.
func _set_status(text: String) -> void:
	status_label.text = text
	var alert := text == "Reconnecting…" or text == "Disconnected" or text == "Connection failed" or text == "Join rejected"
	_table_status.text = text if alert else ""
	_table_status.visible = alert and table.visible


## Mode OptionButton items are data (MODE_OPTIONS), not scene layout.
func _ensure_mode_options() -> void:
	if _mode_option_button.item_count > 0:
		return
	for option in MODE_OPTIONS:
		_mode_option_button.add_item(String(option["label"]))
		_mode_option_button.set_item_metadata(_mode_option_button.item_count - 1, option["value"])
	_mode_option_button.selected = 0


func _ensure_seats_options() -> void:
	if _seats_option_button.item_count > 0:
		return
	for n in range(2, 9):
		_seats_option_button.add_item("%d seats" % n)
		_seats_option_button.set_item_metadata(_seats_option_button.item_count - 1, n)
	_seats_option_button.selected = 0


func _selected_seats() -> int:
	var idx: int = _seats_option_button.selected
	if idx < 0:
		idx = 0
	var meta: Variant = _seats_option_button.get_item_metadata(idx)
	return int(meta) if meta != null else 2


func _select_seats(count: int) -> void:
	for i in _seats_option_button.item_count:
		if int(_seats_option_button.get_item_metadata(i)) == count:
			_seats_option_button.select(i)
			return


## Room LineEdit between IpLineEdit and ConnectButton — a second named input
## on the same row, matching the row's spacing conventions.
func _mode_label(mode: String) -> String:
	return String(MODE_LABELS.get(mode, mode))


## Draw-deadline countdown appended to the DeckButtons row. _process ticks
## the text while draw is armed; render/phase changes only gate visibility.
func _append_feed(line: String) -> void:
	if line == "":
		return
	_feed_lines.append(line)
	while _feed_lines.size() > FEED_MAX_LINES:
		_feed_lines.remove_at(0)
	_event_feed_label.text = "\n".join(_feed_lines)
	_event_feed.visible = true
	if table != null and table.has_method("append_log"):
		table.append_log(line)


func _clear_feed() -> void:
	_feed_lines.clear()
	_event_feed_label.text = ""
	_event_feed.visible = true
	if table != null and table.has_method("clear_log"):
		table.clear_log()


## The server resolved an absent player's draw on the 15s deadline (wave-15
## auto_draw game_event). Transient hint only — snapshots carry the hand.
func _on_auto_drawn(actor_id: String) -> void:
	if actor_id == GameModel.local_session_id:
		_append_feed("Draw timed out — the server drew for you")
	else:
		_append_feed("%s's draw timed out — auto-drawn" % _seat_name(actor_id))


## Card display name for a game_event's details dict: the server's cardName
## when the event carries one (parallel server change adds it to fizzle),
## else the catalog-name fallback keyed on cardId/vvcCardId (the same map
## CardButton uses for hand cards), else "" — the caller picks the generic.
func _event_card_name(details: Dictionary) -> String:
	var raw_name: Variant = details.get("cardName", "")
	var card_name: String = String(raw_name) if raw_name != null else ""
	if card_name != "":
		return card_name
	var card_id: String = String(details.get("cardId", ""))
	if card_id == "":
		card_id = String(details.get("vvcCardId", ""))
	if card_id != "":
		return String(CardButtonScript.CARD_NAMES.get(card_id, card_id))
	return ""


## Match-event feed (T2): every game_event the bridge relays lands here and
## gets one terse banner line. Pure string formatting — the client stays
## dumb. game_over / rematch / auto_draw / defense_resumed already have
## dedicated handling (overlay, rematch_offered, auto_drawn), so they get
## no feed line; unknown future events also show nothing (forward-compat).
func _on_match_event(event: String, actor_id: String, details: Dictionary) -> void:
	var is_local: bool = actor_id == GameModel.local_session_id
	var actor: String = "You" if is_local else _seat_name(actor_id)
	if actor == "":
		actor = "Opponent"
	var card_name: String = _event_card_name(details)
	var line: String = ""
	match event:
		"fizzle":
			Sfx.play("fizzle")
			var reason: String = String(details.get("reason", "")).replace("_", " ")
			## Fizzles with no card to name (e.g. an eval whose board died)
			## fall back to the routed intent that produced them.
			var what: String = card_name
			if what == "":
				var source: String = String(details.get("source", "")).replace("_", " ")
				what = "The %s" % source if source != "" else "A play"
			line = "%s fizzled" % what
			if reason != "":
				line += " (%s)" % reason
			_toast(line)
		"play_card":
			Sfx.play("card_play")
			line = "%s played %s" % [actor, card_name if card_name != "" else "a card"]
			if not is_local and card_name != "":
				_incoming_attack_name = card_name
			_fx_play(is_local)
			_play_card_motion(is_local, details)
		"attack_resolved":
			Sfx.play("attack")
			var damage: float = float(details.get("damage10", 0)) / 10.0
			line = "Attack resolved: −%.1f HP" % damage
			if bool(details.get("artifactHalved", false)):
				line += " · halved by ward"
			## The slash waits for this event. The play only recorded the hit.
			_fx_attack(damage, String(details.get("targetId", "")))
		"eval_function":
			var board_index := int(details.get("boardIndex", 0))
			var scored: PlayerPanel = _panel_for_session(actor_id)
			if scored == null:
				scored = local_panel if is_local else opponent_panel
			if bool(details.get("boardDestroyed", false)):
				Sfx.play("eval_bad")
				line = "%s evaluated — board destroyed" % actor
				_mark_eval(scored, board_index, "ERASED", true)
				_open_eval_cinema(details, "ERASED", "board erased", false, _eval_lines(details, "the board is erased"), is_local, actor_id)
			elif details.has("hpGain10"):
				var gain: float = float(details.get("hpGain10", 0)) / 10.0
				if gain == 0.0:
					line = "%s evaluated — 0 HP. The board needs two letters." % actor
					if scored != null:
						scored.set_score_note(board_index, "two letters are required")
					_mark_eval(scored, board_index, "0", true)
					_open_eval_cinema(details, "0", "0 HP", false, _eval_lines(details, "two letters are required"), is_local, actor_id)
				else:
					Sfx.play("eval")
					line = "%s evaluated a board (+%.1f HP)" % [actor, gain]
					_mark_eval(scored, board_index, "+%.1f" % gain, true)
					_open_eval_cinema(details, "+%.1f" % gain, "+%.1f HP" % gain, true, _eval_lines(details, "the board is blank again"), is_local, actor_id)
			else:
				line = "%s evaluated a board" % actor
		"force_eval":
			Sfx.play("showdown")
			var trigger := String(details.get("trigger", ""))
			var resolution := String(details.get("resolution", ""))
			if trigger == "stalling":
				var counter: String = String(details.get("counter", ""))
				line = "Stalling force-eval" + (" — %s limit reached" % counter if counter != "" else "")
				_stalling_showdown = true
				_stalling_turn = int(GameModel.state.get("turnIndex", -1))
				## Global cap is a draw. VI under the cap blanks expressions.
				## NerdiClash and Classic Clash run a real showdown.
				if resolution == "draw":
					if String(GameModel.state.get("phase", "")) == "gameOver":
						_render_game_over("gameOver", GameModel.state)
				elif _room_mode() == "variable_isolation":
					_soft_wipe = true
				else:
					_open_showdown(actor_id, true)
			else:
				line = "%s forced a showdown" % actor
				_open_showdown(actor_id, false)
		"trap_triggered":
			Sfx.play("trap_fire")
			var trap_panel := _panel_for_session(actor_id)
			_fx_sparks_at(trap_panel.plate_point() if trap_panel != null else local_panel.plate_point())
			var countered: String = String(details.get("countered", "")).replace("_", " ")
			line = "%s trap countered %s" % [
				"Your" if is_local else ("%s's" % actor),
				countered if countered != "" else "the play",
			]
		"trap_set":
			Sfx.play("trap")
			## No card identity in details — trap contents stay private.
			line = "%s set a trap" % actor
			_toast("Trap armed face-down." if is_local else "%s set a trap." % actor, false)
		"play_defense":
			Sfx.play("shield")
			line = "%s defended" % actor
			if card_name != "":
				line += " with %s" % card_name
				_toast("%s answered with %s." % [actor, card_name], false)
			else:
				_toast("%s answered the attack." % actor, false)
		"build_function":
			Sfx.play("build")
			line = "%s built a function" % actor
			## Construction is the opening sheet. Only a play-phase rewrite floats.
			if String(GameModel.state.get("phase", "")) == "play":
				_build_word = "REBUILT"
		"draw_cards":
			Sfx.play("draw")
			var raw_ids: Variant = details.get("cardIds", [])
			var drawn_count: int = raw_ids.size() if raw_ids is Array else 0
			line = "%s drew %d card%s" % [actor, drawn_count, "" if drawn_count == 1 else "s"] if drawn_count > 0 else "%s drew cards" % actor
			var deck_name: String = String(details.get("deck", ""))
			if deck_name != "":
				line += " (%s)" % deck_name
			if is_local:
				_remember_draw(details)
		"end_turn":
			## Your own turn end is obvious from the phase flip — only the
			## opponent's is worth a feed line.
			if not is_local:
				line = "%s ended their turn" % actor
		"defense_resumed":
			line = "Defense window resumed — you can still respond"
	if line != "":
		_append_feed(line)


## One "isolated: N turns left" readout per player, on the life plaque
## under the trap line. Hidden until a timer entry exists for that seat.
func _selected_mode() -> String:
	var idx: int = _mode_option_button.selected
	if idx < 0:
		idx = 0
	var meta: Variant = _mode_option_button.get_item_metadata(idx)
	return String(meta) if meta != null else "nerdiclash"


## Move the picker to a wire mode value — room-browser rows preset it, so
## Connect can't hit the live room's MODE_MISMATCH by accident.
func _select_mode(mode: String) -> void:
	for i in _mode_option_button.item_count:
		if String(_mode_option_button.get_item_metadata(i)) == mode:
			_mode_option_button.select(i)
			return


## Refresh doubles as the lobby dial: a cold socket browses without taking
## a seat (browse_rooms), a live one just re-asks.
func _on_refresh_rooms_pressed() -> void:
	ConnectionManager.browse_rooms(ip_line_edit.text)


func _on_room_listed(rooms: Array) -> void:
	## The lobby pull doubles as the stats pull — get_stats is lobby-level,
	## so browse_rooms and seated refreshes both get an answer. The name
	## field is only a hint: send_stats_request also attaches the stored
	## identity, which the bridge resolves first (wave-22).
	ConnectionManager.send_stats_request(_name_line_edit.text)
	for child in _rooms_vbox.get_children():
		child.queue_free()
	if rooms.is_empty():
		var empty_label := Label.new()
		empty_label.text = "No rooms on this server — connect to start one."
		empty_label.add_theme_color_override("font_color", TEXT_DIM)
		_rooms_vbox.add_child(empty_label)
		return
	for entry in rooms:
		var info: Dictionary = entry
		var listed_name: String = String(info.get("name", ""))
		var listed_mode: String = String(info.get("mode", ""))
		var row := Button.new()
		row.alignment = HORIZONTAL_ALIGNMENT_LEFT
		var listed_cap: int = int(info.get("maxPlayers", 2))
		if listed_cap < 2:
			listed_cap = 2
		row.text = "%s — %d/%d — %s — %s" % [
			listed_name,
			int(info.get("playerCount", 0)),
			listed_cap,
			String(info.get("phase", "waiting")),
			_mode_label(listed_mode) if listed_mode != "" else "?",
		]
		## A live room's mode is fixed — preset the picker to the row's mode
		## so the following Connect agrees with it (MODE_MISMATCH otherwise).
		row.pressed.connect(func() -> void:
			_room_line_edit.text = listed_name
			_select_mode(listed_mode)
			_select_seats(listed_cap)
		)
		_rooms_vbox.add_child(row)


## Render the stats reply: "you: 3W 1L 0D · top: alice 5w/7, bob 2w/4".
## you is null for a name with no recorded matches; top is empty when the
## store has seen no finished games (or persistence is off).
func _on_stats_received(stats: Dictionary) -> void:
	var parts: PackedStringArray = []
	var you: Variant = stats.get("you")
	if you is Dictionary:
		var y: Dictionary = you
		var total: int = int(y.get("wins", 0)) + int(y.get("losses", 0)) + int(y.get("draws", 0))
		if total > 0:
			parts.append("you: %dW %dL %dD" % [int(y.get("wins", 0)), int(y.get("losses", 0)), int(y.get("draws", 0))])
	var top: Array = stats.get("top", [])
	if not top.is_empty():
		var leaders: PackedStringArray = []
		for entry in top:
			var t: Dictionary = entry
			leaders.append("%s %dw/%d" % [String(t.get("name", "?")), int(t.get("wins", 0)), int(t.get("matches", 0))])
		parts.append("top: " + ", ".join(leaders))
	_stats_label.text = " · ".join(parts)


func _on_connect_button_pressed() -> void:
	## Already seated: ConnectionManager ignores the call, so don't clobber
	## the status line with a "Connecting..." that never resolves.
	if ConnectionManager.is_connected_to_room():
		return
	## A held sessionId turns the join into a seat-reclaim attempt
	## (ConnectionManager._rejoin_attempted) — say so up front.
	_reconnect_pending = GameModel.local_session_id != ""
	_set_status("Reconnecting…" if _reconnect_pending else "Connecting...")
	ConnectionManager.connect_to_server(ip_line_edit.text, _name_line_edit.text, _room_line_edit.text, _selected_mode(), _selected_seats())


## leave_room needs a seat, so send_intent's _joined gate is the right
## path — the button is only visible while seated anyway. The bridge's
## left_room reply (room_left) drives the UI back to the lobby.
func _on_leave_pressed() -> void:
	ConnectionManager.send_intent("leave_room")


## The bridge confirmed our leave_room — the seat shows isConnected=false
## to the room but stays reclaimable server-side while it lives. We
## dropped our sessionId/token inside GameModel.reset() (done by
## ConnectionManager on left_room): a later Connect is a fresh seat by
## choice, not a silent reclaim.
func _on_room_left() -> void:
	_local_role = ""
	_leave_button.visible = false
	_set_status("Left room — still connected")
	_clear_feed()
	_clear_motion()
	_prev_hp10_by_sid.clear()
	_hp_delta_by_sid.clear()
	_ward_seen_by_sid.clear()
	if table != null and table.has_method("close_cinema"):
		table.close_cinema()
	_render_from_model()
	## Still on the same socket — refresh the lobby directory in place.
	ConnectionManager.send_list_rooms()


func _on_connected(role: String) -> void:
	_local_role = role
	_apply_screen()
	_leave_button.visible = true
	## confirmed_mode is the bridge's `joined.mode` echo — the room's
	## authoritative mode, which may differ from the picker's request only
	## on a seat reclaim.
	var mode_text: String = _mode_label(ConnectionManager.confirmed_mode)
	## _reconnect_pending mirrors _rejoin_attempted: the join carried our
	## old sessionId and the bridge kept us on the same seat. SEAT_GONE /
	## ROOM_FULL already cleared the flag when a reclaim fell through to a
	## fresh seat, so this only reads "Seat reclaimed" on a true reclaim.
	var base: String = ("Seat reclaimed as %s" if _reconnect_pending else "Connected as %s") % role
	_reconnect_pending = false
	_set_status(base if mode_text == "" else "%s — %s" % [base, mode_text])


func _on_state_changed(_snapshot: Dictionary) -> void:
	## A fresh snapshot is the server's acknowledgement of any in-flight
	## build_function intent, so Build buttons re-enable here (see the
	## rebuild in _render_construction_panel).
	_pending_build_board_ids.clear()
	var phase: String = String(GameModel.state.get("phase", ""))
	if phase != _last_phase:
		_armed_deck = ""
		## The first snapshot is initialization, not a transition — flash
		## only real phase changes (wave-14 T4).
		if _last_phase != "":
			_flash_phase_label()
			Sfx.play("phase")
		_last_phase = phase
	_render_from_model()


func _on_connection_error(code: String, message: String) -> void:
	if code == "ERR_CONNECT_FAILED" or code == "ERR_CONNECT":
		_set_status("Connection failed")
	elif code == "ERR_DISCONNECTED":
		## With a held sessionId the ~1s auto-retry is a seat-reclaim join —
		## only the "retrying" message actually schedules it; a second
		## consecutive drop says "press Connect" and waits for the user.
		if GameModel.local_session_id != "" and message.contains("retrying"):
			_reconnect_pending = true
			_set_status("Reconnecting…")
		else:
			_set_status("Disconnected")
	elif code == "ROOM_FULL" or code == "SEAT_GONE":
		## The reclaim attempt failed — a following "connected" (SEAT_GONE
		## falls through to a fresh seat) is not a reclaim.
		_reconnect_pending = false
		_set_status("Disconnected")
	elif code == "GAME_OVER":
		_set_status("Game over")
	elif code == "INVALID_PAYLOAD" or code == "MODE_MISMATCH" or code == "ALREADY_JOINED":
		## The bridge keeps the socket open on join rejections — without a
		## status update the label stays stuck on "Connecting..." forever.
		if not ConnectionManager.is_connected_to_room():
			_set_status("Join rejected")
	## A drop/ROOM_FULL leaves us unseated — Leave only exists while the
	## bridge still holds a seat for this socket.
	_leave_button.visible = ConnectionManager.is_connected_to_room()
	_apply_screen()
	## Server rejections (INVALID_TARGET etc.) surface here too — the dumb
	## client's only feedback channel for refused intents is the error modal.
	_show_error(code, message)


## Transient banner for server-sent errors and local routing hints
## (auto-dismissed by ErrorDismissTimer). Pass an empty code for hint text.
func _show_error(code: String, message: String) -> void:
	if code != "":
		Sfx.play("error")
	error_label.text = message if code == "" else "%s\n%s" % [code, message]
	error_modal.visible = true
	error_dismiss_timer.start()


func _on_error_dismiss_timeout() -> void:
	error_modal.visible = false


func _render_from_model() -> void:
	_apply_screen()
	var state: Dictionary = GameModel.state
	var phase: String = String(state.get("phase", "waiting"))
	turn_phase_label.text = String(PHASE_LABELS.get(phase, phase))
	turn_phase_label.add_theme_color_override("font_color", PHASE_COLORS.get(phase, PHASE_DEFAULT_COLOR))
	var turn_owner: String = String(state.get("currentTurnPlayerId", ""))
	var is_mine: bool = turn_owner != "" and turn_owner == GameModel.local_session_id
	var owner_name: String = "—"
	var seated: Dictionary = state.get("players", {}).get(turn_owner, {})
	var display_name: String = String(seated.get("displayName", "")) if seated is Dictionary else ""
	if display_name != "":
		owner_name = display_name
	elif is_mine:
		owner_name = "You"
	elif turn_owner != "":
		owner_name = "Opponent"
	if phase == "construction":
		turn_owner_label.text = "Build: all players"
	elif phase == "waiting" or phase == "":
		turn_owner_label.text = ""
	elif phase == "defense":
		if _is_defense_target(state):
			turn_owner_label.text = "Response: you"
		else:
			var defender_id := String(state.get("pendingAttackTargetId", ""))
			var defender_name := _seat_name(defender_id) if defender_id != "" else "opponent"
			turn_owner_label.text = "Response: %s" % defender_name
	elif phase == "gameOver":
		turn_owner_label.text = "Match complete"
	else:
		turn_owner_label.text = "Turn: %s%s" % [owner_name, " (you)" if is_mine else ""]

	var local_player: Dictionary = GameModel.local_player()
	var opponent_player: Dictionary = GameModel.opponent_player()
	var opps: Array = GameModel.opponent_players()
	var watch_boards := _soft_wipe or _build_word != ""
	var before_local: Array = local_panel.board_facts() if watch_boards else []
	var before_opps: Dictionary = {}
	if watch_boards:
		for panel in _opponent_panels():
			if panel is PlayerPanel:
				before_opps[(panel as PlayerPanel).session_id] = (panel as PlayerPanel).board_facts()
	local_panel.update_from_player(local_player, "You", "Your HP: ")
	_sync_opponent_roster(opps, phase)
	_layout_player_panels(local_player, opponent_player)
	local_panel.set_frame_color(SEAT_TEAL)
	_prev_hp10_local = _render_hp_delta(_hp_delta_local, local_player, _prev_hp10_local)
	_watch_ward(local_player, true)
	_watch_ward(opponent_player, false)
	_ward_ready = true

	_prune_selections(local_player)
	_render_deck_counts(local_player)
	_rebuild_hand(local_player)
	_update_action_button_states(local_player)
	_render_construction_panel(phase, local_player)
	_render_defense_banner(phase, state)
	_render_game_over(phase, state)
	_render_mode_badge(state)
	_render_isolation_badges(state, local_player, opponent_player)
	_update_targeting_bar(local_player)
	_render_turn_hint(phase, is_mine, local_player)
	_render_match_status(state, local_player, opponent_player)
	_render_quiet_clock(phase, state)
	_render_waiting_state(phase, local_player)
	_sync_reading_room(phase, is_mine, local_player, opponent_player, state)
	if watch_boards:
		if _soft_wipe:
			_sweep_wiped(local_panel, before_local)
			for panel in _opponent_panels():
				if panel is PlayerPanel:
					_sweep_wiped(panel as PlayerPanel, before_opps.get((panel as PlayerPanel).session_id, []))
			_soft_wipe = false
			_toast("Quiet turns wiped the open expressions.", false)
		if _build_word != "":
			_float_rebuilt(local_panel, before_local, _build_word)
			for panel in _opponent_panels():
				if panel is PlayerPanel:
					_float_rebuilt(panel as PlayerPanel, before_opps.get((panel as PlayerPanel).session_id, []), _build_word)
			_build_word = ""
	_settle_showdown()
	if phase == "construction" or phase == "waiting" or phase == "":
		_stalling_showdown = false
	elif phase != "gameOver" and _stalling_showdown and int(state.get("turnIndex", -1)) != _stalling_turn:
		_stalling_showdown = false
	_retire_stage(phase, is_mine, local_player)


## Drops selection ids whose card has left the hand (consumed by a
## server-side resolution) so a stale id never rides along on an intent.
func _prune_selections(local_player: Dictionary) -> void:
	var hand: Array = local_player.get("hand", [])
	if GameModel.selected_variable_value_card_id != "" and not _hand_has_card(hand, GameModel.selected_variable_value_card_id):
		GameModel.selected_variable_value_card_id = ""
	if GameModel.selected_factor_card_id != "" and not _hand_has_card(hand, GameModel.selected_factor_card_id):
		GameModel.selected_factor_card_id = ""


func _hand_has_card(hand: Array, card_id: String) -> bool:
	for card in hand:
		if String(card.get("id", "")) == card_id:
			return true
	return false


## First active own board — the default target for board-scoped plays and
## eval_function.
func _first_active_board_id(local_player: Dictionary) -> String:
	for board in local_player.get("boards", []):
		if bool(board.get("isActive", false)):
			return String(board.get("boardId", ""))
	return ""


## First active board holding a 2-D matrix — Transform Lens / Eigen Lance /
## Inverse Lance / Cramer's Lance only affect matrix boards (anything else fizzles or rejects
## server-side; see server/src/math/linalg.ts for the detection rule this mirrors).
func _first_active_matrix_board_id(player: Dictionary) -> String:
	for board in player.get("boards", []):
		if not bool(board.get("isActive", false)):
			continue
		if String(board.get("domain", "")) == "matrix" or String(board.get("expression", "")).begins_with("matrix("):
			return String(board.get("boardId", ""))
	return ""


## Every distinct non-reserved identifier token in an expression, sorted —
## the candidate variables a targeting-bar flow picks between (the survivor
## of a VI strike, the substituted symbol of a composition).
## Top-level +/− terms, matching server countTerms: unwrap outer parens,
## split on binary + and −, leave unary minus (including `-(x + y)`) intact.
func _split_expression_terms(expression: String) -> Array:
	var s := _unwrap_outer_parens(expression)
	if s == "":
		return []
	var terms: Array = []
	var start := 0
	var depth := 0
	var i := 0
	while i < s.length():
		var ch := s[i]
		if ch == "(":
			depth += 1
		elif ch == ")":
			depth -= 1
		elif depth == 0 and (ch == "+" or ch == "-"):
			if _is_unary_sign(s, i, start):
				i += 1
				continue
			var piece := s.substr(start, i - start).strip_edges()
			if piece != "":
				terms.append(piece)
			start = i + 1
		i += 1
	var last := s.substr(start).strip_edges()
	if last != "":
		terms.append(last)
	return terms if not terms.is_empty() else [s]


func _unwrap_outer_parens(expression: String) -> String:
	var t := expression.strip_edges()
	while t.begins_with("("):
		var close := _matching_paren_index(t, 0)
		if close != t.length() - 1:
			break
		t = t.substr(1, t.length() - 2).strip_edges()
	return t


func _matching_paren_index(s: String, open_i: int) -> int:
	var depth := 0
	for i in range(open_i, s.length()):
		if s[i] == "(":
			depth += 1
		elif s[i] == ")":
			depth -= 1
			if depth == 0:
				return i
	return -1


func _is_unary_sign(s: String, i: int, start: int) -> bool:
	var j := i - 1
	while j >= start and s[j] == " ":
		j -= 1
	if j < start:
		return true
	return s[j] in "+-*/^%(<,"


func _board_expression(player: Dictionary, board_id: String) -> String:
	for board in player.get("boards", []):
		if typeof(board) != TYPE_DICTIONARY:
			continue
		if String(board.get("boardId", "")) == board_id:
			return String(board.get("expression", ""))
	return ""


func _offer_derivative_term_choices(expression: String) -> void:
	if table == null or not table.has_method("set_tray_choices"):
		return
	var terms: Array = _split_expression_terms(expression)
	var ids: Array = ["all"]
	var labels: Array = ["Whole function"]
	if terms.size() >= 2:
		for i in terms.size():
			ids.append(str(i))
			labels.append(String(terms[i]))
	table.call("set_tray_choices", ids, labels)


func _apply_term_index(payload: Dictionary) -> void:
	if table == null or not table.has_method("tray_choice"):
		return
	var choice := String(table.call("tray_choice"))
	if choice == "" or choice == "all":
		return
	if choice.is_valid_int():
		payload["termIndex"] = int(choice)


func _expression_variables(expression: String) -> Array:
	var found: Dictionary = {}
	var regex := RegEx.new()
	regex.compile("[A-Za-z_]+")
	for m in regex.search_all(expression):
		var token: String = m.get_string()
		if not RESERVED_EXPR_NAMES.has(token):
			found[token] = true
	var variables: Array = found.keys()
	variables.sort()
	return variables


## Number-deck cards (Prime/Irrational — anything carrying a numeric
## payload) arm as attack factors instead of playing directly. Anchor VVCs
## also match but are routed earlier by subtype.
func _is_number_card(card: Dictionary) -> bool:
	var subtype: String = String(card.get("subtype", ""))
	if subtype == "Prime" or subtype == "Irrational":
		return true
	return String(card.get("numericValue", "")) != "" or float(card.get("value", 0)) != 0.0


## True while the local player is the attack target of the defense phase.
## pendingAttackTargetId is authoritative; when absent (older snapshots)
## the defender is simply the player whose turn it is not.
func _is_defense_target(state: Dictionary) -> bool:
	var target_id: String = String(state.get("pendingAttackTargetId", ""))
	if target_id != "":
		return target_id == GameModel.local_session_id
	return not GameModel.is_local_turn()


## Rebuilds the construction UI from scratch on every render (mirroring the
## hand rebuild). Rows are only present while phase == "construction"; in any
## other phase the whole panel is hidden and its children are cleared so no
## stale LineEdit text survives into the next construction window.
## Uses reconciliation to preserve LineEdit nodes across snapshots.
var _board_row_cache: Dictionary = {}  # boardId -> HBoxContainer

## The plate on the local board is the editor. The old construction form
## stays in the scene and stays hidden.
func _render_waiting_state(phase: String, local_player: Dictionary) -> void:
	var waiting: bool = phase == "waiting" or phase == ""
	var setup_phase: bool = waiting or phase == "construction"
	_waiting_center.visible = waiting
	if waiting and not _waiting_shown:
		var sheet := _waiting_center.get_node_or_null("WaitingPanel") as Control
		ReadingRoom.sheet_in(sheet)
	_waiting_shown = waiting
	var waiting_title := _waiting_center.get_node_or_null("WaitingPanel/WaitingBox/WaitingTitle") as Label
	var waiting_sub := _waiting_center.get_node_or_null("WaitingPanel/WaitingBox/WaitingSubtitle") as Label
	var wait_cap := int(GameModel.state.get("maxPlayers", 2))
	if wait_cap < 2:
		wait_cap = 2
	if waiting_title != null:
		waiting_title.text = "Waiting for players" if wait_cap > 2 else "Waiting for opponent"
	if waiting_sub != null:
		if wait_cap > 2:
			waiting_sub.text = "You are seated. The match table will appear when the room is full (%d seats)." % wait_cap
		else:
			waiting_sub.text = "You are seated. The match table will appear when another player joins."
	_hand_rail.visible = true
	opponent_panel.visible = not waiting
	for panel in _opponent_panels():
		if panel is PlayerPanel:
			(panel as CanvasItem).visible = not waiting
	local_panel.visible = not waiting
	var facts := table.get_node_or_null("Shell/Main/ColOpp/FactsMargin/Facts") as Control
	if facts == null:
		facts = table.get_node_or_null("Shell/Main/ColOpp/Facts") as Control
	if facts != null:
		var show_facts := not waiting and GameModel.opponent_players().size() <= 1
		facts.visible = show_facts
		var wrap := facts.get_parent()
		if wrap != null and wrap.name == "FactsMargin":
			wrap.visible = show_facts
	if table.has_method("get"):
		var opp_host: Variant = table.get("opp_boards_host")
		var my_host: Variant = table.get("my_boards_host")
		if opp_host is Control:
			(opp_host as Control).visible = not waiting
		if my_host is Control:
			(my_host as Control).visible = not waiting
	hand_vbox.visible = true
	if not waiting:
		return
	if _turn_hint_label != null:
		_turn_hint_label.visible = false
	_hide_card_inspector()
	var mode: String = ConnectionManager.confirmed_mode
	if mode == "":
		mode = ConnectionManager.game_mode
	_waiting_room_label.text = "Room: %s · Mode: %s" % [ConnectionManager.room_name, _mode_label(mode)]
	var seat_name: String = String(local_player.get("displayName", ""))
	if seat_name == "":
		seat_name = "You"
	var cap := int(GameModel.state.get("maxPlayers", 2))
	if cap < 2:
		cap = 2
	var seated_n: int = GameModel.state.get("players", {}).size()
	_waiting_player_label.text = "Seat: %s · %d/%d" % [seat_name, seated_n, cap]
	_event_feed.visible = true


func _sync_reading_room(phase: String, is_mine: bool, local_player: Dictionary, opponent_player: Dictionary, state: Dictionary) -> void:
	if table == null or not table.has_method("set_table_state"):
		return
	var seconds_left := _deadline_seconds_left()
	var seconds_total := 0
	match phase:
		"construction":
			seconds_total = 60
		"draw":
			seconds_total = 15
		"play":
			seconds_total = 30
		"defense":
			seconds_total = 15
	var stall := int(state.get("consecutive_no_eval_turns", 0))
	var hp10 := int(local_player.get("hp10", 0))
	var danger_on := stall >= 4 or (bool(local_player.get("everGainedHP", false)) and hp10 <= 105)
	table.call("set_table_state", phase, is_mine, danger_on, stall, seconds_left, seconds_total)
	if _playmat != null and _playmat.has_method("set_danger"):
		_playmat.call("set_danger", danger_on)
	var actions_left := maxi(0, 2 - int(local_player.get("actionsUsedThisTurn", 0)))
	var agg_left := 0
	if phase == "play" and is_mine and not bool(local_player.get("aggressiveActionUsedThisTurn", false)):
		agg_left = 1
	table.call("set_econ", actions_left, agg_left)
	var opp_boards: Array = opponent_player.get("boards", [])
	var live := 0
	for board in opp_boards:
		if bool(board.get("isActive", false)):
			live += 1
	var trap_set := String(opponent_player.get("trapCardId", "")) != "" or bool(opponent_player.get("trapSet", false))
	var iso_left := 0
	var timers: Variant = state.get("variable_isolation_timers", {})
	if timers is Dictionary:
		iso_left = int((timers as Dictionary).get(String(opponent_player.get("sessionId", "")), 0))
	table.call(
		"set_opponent_facts",
		int(opponent_player.get("handCount", 0)),
		live,
		opp_boards.size(),
		trap_set,
		iso_left,
		stall
	)
	var gy: Array = local_player.get("graveyard", [])
	var ogy: Array = opponent_player.get("graveyard", [])
	table.call("set_discard_count", gy.size() + ogy.size())
	var cap := int(state.get("maxPlayers", 2))
	if cap < 2:
		cap = 2
	var seat_n := 1
	if _local_role.begins_with("p") and _local_role.length() > 1:
		seat_n = maxi(1, int(_local_role.substr(1)))
	var seat := "seat  %d / %d" % [seat_n, cap]
	table.call("set_mode_and_turn", _mode_label(String(state.get("mode", ""))), int(state.get("turnIndex", 0)), seat)


func _toggle_fullscreen() -> void:
	var mode: int = DisplayServer.window_get_mode()
	if mode == DisplayServer.WINDOW_MODE_FULLSCREEN or mode == DisplayServer.WINDOW_MODE_EXCLUSIVE_FULLSCREEN:
		DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
		_window_button.text = "Fullscreen"
	else:
		DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_FULLSCREEN)
		_window_button.text = "Windowed"


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_F11:
			_toggle_fullscreen()
			get_viewport().set_input_as_handled()
		elif event.keycode == KEY_ESCAPE:
			_close_stage(true)
			if table != null and table.has_method("close_anchors"):
				table.close_anchors()
			get_viewport().set_input_as_handled()


func _layout_player_panels(_local_player: Dictionary, _opponent_player: Dictionary) -> void:
	# Reading Room grid owns plaque size. Boards are docked into the arena.
	pass


func _opponent_panels() -> Array:
	if table != null and table.has_method("all_opponent_panels"):
		return table.all_opponent_panels()
	if opponent_panel != null:
		return [opponent_panel]
	return []


func _panel_for_session(session_id: String) -> PlayerPanel:
	if session_id != "" and session_id == GameModel.local_session_id:
		return local_panel
	for panel in _opponent_panels():
		if panel is PlayerPanel and (panel as PlayerPanel).session_id == session_id:
			return panel as PlayerPanel
	return opponent_panel


func _clear_opponent_picks() -> void:
	for panel in _opponent_panels():
		if panel is PlayerPanel:
			(panel as PlayerPanel).clear_picks()


func _bind_opponent_panel(panel: PlayerPanel) -> void:
	if panel == null:
		return
	if not panel.plate_picked.is_connected(_on_plate_picked):
		panel.plate_picked.connect(_on_plate_picked)
	if not panel.letter_picked.is_connected(_on_letter_picked):
		panel.letter_picked.connect(_on_letter_picked)
	panel.drop_zone = "opp"
	panel.set_hero_on_right(true)
	_ensure_hp_delta(panel)


func _ensure_hp_delta(panel: PlayerPanel) -> Label:
	if panel == null:
		return null
	var existing := panel.find_child("HpDelta", true, false) as Label
	if existing != null:
		return existing
	var hp := panel.find_child("HPLabel", true, false) as Label
	if hp == null:
		return null
	var delta := Label.new()
	delta.name = "HpDelta"
	delta.visible = false
	delta.mouse_filter = Control.MOUSE_FILTER_IGNORE
	delta.add_theme_font_size_override("font_size", 14)
	hp.add_child(delta)
	return delta


func _sync_opponent_roster(opps: Array, phase: String) -> void:
	var waiting: bool = phase == "waiting" or phase == ""
	var count := 0 if waiting else opps.size()
	var panels: Array = [opponent_panel]
	if table != null and table.has_method("sync_opponent_roster"):
		panels = table.sync_opponent_roster(count)
	var multi := count > 1
	var think_phases: bool = phase in ["play", "draw", "defense"]
	var turn_id := String(GameModel.state.get("currentTurnPlayerId", ""))
	for i in panels.size():
		var panel: PlayerPanel = panels[i] as PlayerPanel
		if panel == null:
			continue
		_bind_opponent_panel(panel)
		var player: Dictionary = opps[i] if i < opps.size() and typeof(opps[i]) == TYPE_DICTIONARY else {}
		panel.session_id = String(player.get("sessionId", ""))
		if panel.has_method("set_roster_extras"):
			panel.set_roster_extras(multi)
		var fallback := "Opponent"
		if not player.is_empty():
			var named := String(player.get("displayName", ""))
			if named != "":
				fallback = named
		panel.update_from_player(player, fallback, "HP: ")
		panel.set_frame_color(SEAT_RUST)
		panel.visible = not waiting
		var delta := _ensure_hp_delta(panel)
		var sid := panel.session_id
		if sid != "":
			_hp_delta_by_sid[sid] = delta
			_prev_hp10_by_sid[sid] = _render_hp_delta(delta, player, _prev_hp10_by_sid.get(sid, null))
		if i == 0:
			_hp_delta_opponent = delta
			_prev_hp10_opponent = _prev_hp10_by_sid.get(sid, _prev_hp10_opponent)
		if panel.has_method("set_thinking"):
			if multi:
				panel.set_thinking(think_phases and sid != "" and sid == turn_id)
			else:
				panel.set_thinking(think_phases and not GameModel.is_local_turn())
		if multi and i > 0 and table != null and table.has_method("set_extra_board_caption"):
			table.set_extra_board_caption(i - 1, fallback)
		if i > 0:
			_watch_ward_named(player, sid)


func _panel_height_for(player: Dictionary) -> float:
	var board_count: int = max(1, mini(player.get("boards", []).size(), 3))
	if board_count >= 3:
		return 156.0
	if board_count == 2:
		return 140.0
	return 124.0


func _render_construction_panel(phase: String, _local_player: Dictionary) -> void:
	construction_panel.visible = false
	var allow_destroyed: bool = String(GameModel.state.get("mode", "")) == "variable_isolation"
	var sheet = table.get("cons_sheet") if table != null else null
	var board_id := _construction_board_id(_local_player, phase, allow_destroyed)
	var rebuild := phase == "play"
	if sheet != null and sheet.has_method("show_sheet") and board_id != "":
		sheet.show_sheet(
			board_id,
			rebuild,
			_deadline_seconds_left(),
			_board_domain(_local_player, board_id),
			_opening_tokens(_local_player),
		)
		local_panel.set_plate_editor(false, _pending_build_board_ids, allow_destroyed)
	else:
		if sheet != null and sheet.has_method("hide_sheet"):
			sheet.hide_sheet()
		local_panel.set_plate_editor(false, _pending_build_board_ids, allow_destroyed)


func _board_domain(player: Dictionary, board_id: String) -> String:
	for board in player.get("boards", []):
		if typeof(board) != TYPE_DICTIONARY:
			continue
		if String(board.get("boardId", "")) != board_id:
			continue
		var domain := String(board.get("domain", "poly"))
		return domain if domain != "" else "poly"
	return "poly"


func _opening_tokens(player: Dictionary) -> PackedStringArray:
	var tokens := PackedStringArray()
	for card in player.get("variableCards", []):
		if typeof(card) != TYPE_DICTIONARY:
			continue
		if bool(card.get("spent", false)):
			continue
		var label := String(card.get("expressionPayload", card.get("name", "")))
		if label != "":
			tokens.append(label)
	for card in player.get("hand", []):
		if typeof(card) != TYPE_DICTIONARY:
			continue
		var subtype := String(card.get("subtype", ""))
		if subtype == "Prime" or subtype == "Irrational":
			var shown := String(card.get("numericValue", card.get("name", "")))
			if shown != "":
				tokens.append(shown)
	return tokens


func _construction_board_id(local_player: Dictionary, phase: String, allow_destroyed: bool) -> String:
	if _pending_build_board_ids.size() > 0:
		return ""
	var boards: Array = local_player.get("boards", [])
	if phase == "construction":
		for board in boards:
			if typeof(board) != TYPE_DICTIONARY:
				continue
			if String(board.get("expression", "")).strip_edges() == "" and String(board.get("boardId", "")) != "":
				return String(board.get("boardId", ""))
		return ""
	if phase == "play" and GameModel.is_local_turn():
		for board in boards:
			if typeof(board) != TYPE_DICTIONARY:
				continue
			var bid := String(board.get("boardId", ""))
			if bid == "":
				continue
			var expr := String(board.get("expression", "")).strip_edges()
			var active := bool(board.get("isActive", false))
			if expr == "" and (active or allow_destroyed):
				return bid
	return ""


## Builds one construction row: short board id, current expression, an entry
## field, and a Build button. The Build button starts disabled if this board
## already has an intent in flight (see _pending_build_board_ids).
func _make_board_row(board_id: String, expression: String) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)

	var id_label := Label.new()
	id_label.text = board_id.substr(0, 8) if board_id != "" else "(no id)"
	id_label.add_theme_color_override("font_color", TEXT_DIM)
	id_label.add_theme_font_size_override("font_size", 12)
	row.add_child(id_label)

	var expr_label := Label.new()
	expr_label.text = expression if expression != "" else "— none —"
	expr_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	expr_label.add_theme_font_override("font", _mono_font())
	expr_label.add_theme_color_override("font_color", MATH_GREEN)
	row.add_child(expr_label)

	var entry := LineEdit.new()
	entry.placeholder_text = "e.g. x + y"
	entry.text = expression
	entry.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	entry.custom_minimum_size = Vector2(220, 0)
	entry.add_theme_stylebox_override("normal", _entry_stylebox())
	entry.add_theme_color_override("font_color", Color(0.878, 0.878, 0.878))
	row.add_child(entry)

	var build_button := Button.new()
	build_button.text = "Build"
	build_button.disabled = _pending_build_board_ids.has(board_id)
	_style_button_primary(build_button)
	build_button.pressed.connect(_on_build_pressed.bind(board_id, entry, build_button))
	row.add_child(build_button)

	return row


## Lazily-built shared monospace font for construction-row expression readouts.
var _mono_font_cache: SystemFont
func _mono_font() -> SystemFont:
	if _mono_font_cache == null:
		_mono_font_cache = SystemFont.new()
		_mono_font_cache.font_names = PackedStringArray(["JetBrains Mono", "Menlo", "Consolas", "monospace"])
	return _mono_font_cache


## A dark inset field style matching the "calculator display" look elsewhere.
func _entry_stylebox() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.078, 0.078, 0.133)
	sb.set_corner_radius_all(4)
	sb.set_border_width_all(1)
	sb.border_color = Color(0.227, 0.227, 0.361)
	sb.content_margin_left = 8
	sb.content_margin_right = 8
	sb.content_margin_top = 4
	sb.content_margin_bottom = 4
	return sb


## Filled green primary-button styling with hover/pressed/disabled states.
## Applied to dynamically-created Build buttons so they match the static
## primary actions defined in game.tscn.
func _style_button_primary(btn: Button) -> void:
	btn.custom_minimum_size = Vector2(90, 36)
	btn.add_theme_color_override("font_color", Color(1, 1, 1))
	btn.add_theme_color_override("font_hover_color", Color(1, 1, 1))
	btn.add_theme_color_override("font_pressed_color", Color(1, 1, 1))
	btn.add_theme_color_override("font_disabled_color", Color(0.5, 0.5, 0.6))
	btn.add_theme_stylebox_override("normal", _button_fill(Color(0.133, 0.8, 0.4)))
	btn.add_theme_stylebox_override("hover", _button_fill(Color(0.196, 0.86, 0.463)))
	btn.add_theme_stylebox_override("pressed", _button_fill(Color(0.098, 0.6, 0.302)))
	btn.add_theme_stylebox_override("focus", _button_fill(Color(0.133, 0.8, 0.4)))
	btn.add_theme_stylebox_override("disabled", _button_fill(Color(0.176, 0.176, 0.235, 0.4)))


func _button_fill(bg: Color) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.set_corner_radius_all(6)
	sb.content_margin_left = 14
	sb.content_margin_right = 14
	sb.content_margin_top = 8
	sb.content_margin_bottom = 8
	return sb


func _on_build_pressed(board_id: String, entry: LineEdit, build_button: Button) -> void:
	_submit_plate(board_id, entry.text, build_button)


## Plate Submit. Domain is whatever the board already has. No domain field.
func _on_plate_submitted(board_id: String, expression: String) -> void:
	_submit_plate(board_id, expression, null)


func _submit_plate(board_id: String, expression: String, build_button: Button) -> void:
	var expr: String = expression.strip_edges()
	if expr == "" or expr.length() > MAX_EXPRESSION_LEN or board_id == "":
		return
	if build_button != null:
		build_button.disabled = true
	_pending_build_board_ids[board_id] = true
	ConnectionManager.send_intent("build_function", {
		"boardId": board_id,
		"expression": expr,
	})


## Builds the defense banner once — a PanelContainer with a status label
## and a Pass button — parked right under the phase row. Only visible while
## phase == "defense" (see _render_defense_banner).
func _render_defense_banner(phase: String, state: Dictionary) -> void:
	var defending: bool = phase == "defense"
	var opening := defending and not _defense_center.visible
	_defense_center.visible = defending
	_set_defense_dim(defending)
	if not defending:
		_incoming_attack_name = ""
		if table.has_method("clear_defense_cards"):
			table.clear_defense_cards()
		return
	if opening:
		ReadingRoom.sheet_in(_defense_banner)
		_sting(Color(0.95, 0.55, 0.28))

	var is_target: bool = _is_defense_target(state)
	_defense_label.visible = false
	_negate_button.visible = false
	_defense_pass_button.visible = is_target
	_defense_pass_button.text = "Take the hit"
	_defense_pass_button.disabled = bool(state.get("defenseResponseUsed", false))
	if table.has_method("set_defense_sheet"):
		table.set_defense_sheet(
			_defense_title_text(state),
			_defense_sub_text(state, is_target),
			_defense_note_text(is_target),
			_deadline_seconds_left(),
			15,
			_defense_answer_cards() if is_target else []
		)


func _defense_banner_text() -> String:
	return _defense_title_text(GameModel.state)


func _defense_title_text(state: Dictionary) -> String:
	if _incoming_attack_name != "":
		return "Incoming: %s" % _incoming_attack_name
	var damage: float = float(state.get("pendingAttackDamage10", 0)) / 10.0
	if damage > 0.0:
		return "Incoming: %.1f HP" % damage
	return "Incoming attack"


func _defense_sub_text(state: Dictionary, is_target: bool) -> String:
	var source_id := String(state.get("pendingAttackSourceId", ""))
	var target_id := String(state.get("pendingAttackTargetId", ""))
	var attacker := _seat_name(source_id)
	if attacker == "" or (attacker == "Opponent" and source_id == ""):
		attacker = _seat_name(String(GameModel.opponent_player().get("sessionId", "")))
	if attacker == "":
		attacker = "Opponent"
	var defender := _seat_name(target_id)
	if defender == "":
		defender = "Opponent"
	var damage: float = float(state.get("pendingAttackDamage10", 0)) / 10.0
	if is_target:
		return "%s attacked (%.1f HP). One card may answer it — or take the hit." % [attacker, damage]
	return "%s is defending a %.1f HP hit." % [defender, damage]


func _defense_note_text(is_target: bool) -> String:
	if not is_target:
		var target_id := String(GameModel.state.get("pendingAttackTargetId", ""))
		var defender := _seat_name(target_id)
		if defender == "" or defender == "You":
			return "Waiting on their answer."
		return "Waiting on %s's answer." % defender
	if _reactive_defense_card_id() == "":
		return "No reactive card in hand — take the hit, or the window closes on its own."
	return "Shields and traps may answer. One card."


func _defense_answer_cards() -> Array:
	var out: Array = []
	for card in GameModel.local_player().get("hand", []):
		if typeof(card) != TYPE_DICTIONARY:
			continue
		var card_type: String = String(card.get("cardType", ""))
		if card_type == "shield" or card_type == "defense" or card_type == "trap":
			var row: Dictionary = card.duplicate()
			row["ok"] = true
			out.append(row)
	return out


func _on_defense_card_picked(card_id: String) -> void:
	if card_id == "":
		return
	ConnectionManager.send_intent("play_defense", {
		"cardId": card_id,
		"targetTriggerId": String(GameModel.state.get("pendingTriggerId", "")),
	})


func _set_defense_dim(on: bool) -> void:
	if on == _defense_dim_on:
		return
	_defense_dim_on = on
	if _dim_tween != null and _dim_tween.is_valid():
		_dim_tween.kill()
	_dim_tween = create_tween()
	_dim_tween.tween_property(_defense_dim, "modulate:a", 1.0 if on else 0.0, 0.14)


func _reactive_defense_card_id() -> String:
	var trap_fallback: String = ""
	for card in GameModel.local_player().get("hand", []):
		var card_type: String = String(card.get("cardType", ""))
		var card_id: String = String(card.get("id", ""))
		if card_type == "shield" or card_type == "defense":
			return card_id
		if card_type == "trap" and trap_fallback == "":
			trap_fallback = card_id
	return trap_fallback


## Same play_defense intent as clicking Aegis Guard. Pass stays end_turn.
func _on_defense_negate_pressed() -> void:
	var shield_id: String = _reactive_defense_card_id()
	if shield_id == "":
		return
	ConnectionManager.send_intent("play_defense", {
		"cardId": shield_id,
		"targetTriggerId": String(GameModel.state.get("pendingTriggerId", "")),
	})


func _deadline_seconds_left() -> int:
	var deadline_ms: float = float(GameModel.state.get("turnDeadline", 0))
	var now_ms: float = Time.get_unix_time_from_system() * 1000.0
	return int(max(0.0, (deadline_ms - now_ms) / 1000.0))


## Passing on defense is just end_turn — the server treats it as declining
## to play a reactive card and applies the pending attack damage.
func _on_defense_pass_pressed() -> void:
	ConnectionManager.send_intent("end_turn", {})


## Builds the targeting bar once — a labeled PanelContainer with an
## options row (board buttons on the board steps, variable buttons on the
## variable step) and an explicit Cancel button. Parked just above
## HandVBox, next to the cards being played.
func _begin_target_flow(flow: String, card_id: String, card_type: String) -> void:
	var candidates: Array = _composition_outers() if flow == "composition" else _all_board_candidates()
	var needed: int = 2 if flow == "composition" else 1
	if candidates.size() < needed:
		_append_feed(_flow_empty_hint(flow))
		return
	_target_flow = flow
	_target_card_id = card_id
	_target_card_type = card_type
	_target_outer = {}
	_target_inner = {}
	_target_pick_sig = ""
	_target_bar.visible = false
	_pick_cancel.visible = true
	_show_board_pick(candidates)


func _cancel_target_flow() -> void:
	var staged_was := _staged_card_id
	var target_was := _target_card_id
	_target_flow = ""
	_target_card_id = ""
	_target_card_type = ""
	_target_outer = {}
	_target_inner = {}
	_target_pick_sig = ""
	_bound_lower_id = ""
	_bound_upper_id = ""
	_approach_card_id = ""
	if _target_bar != null:
		_target_bar.visible = false
	if _pick_cancel != null:
		_pick_cancel.visible = false
	local_panel.clear_picks()
	_clear_opponent_picks()
	if staged_was != "" and staged_was == target_was:
		_staged_card_id = ""
		_stage_confirm = Callable()
		if table != null and table.has_method("close_tray"):
			table.call("close_tray")
		_mark_hand_pick()


## The banner hint when a flow's board step finds no candidates — either
## up front (the click guard in _begin_target_flow) or mid-pick when a
## snapshot shrinks the set (_show_board_pick's empty branch).
func _flow_empty_hint(flow: String) -> String:
	if flow != "composition":
		return "No active boards to strike"
	if not _target_outer.is_empty():
		return "Composition needs a live board in a different domain"
	return "Composition needs two live boards in different domains"


## Every active board on the table as a pick candidate {kind, id, owner,
## expression} — own boards target self_board, the opponent's opp_board
## (public in snapshots). Both kinds are legal strike targets in VI;
## own-board strikes are just usually bad strategy.
func _all_board_candidates() -> Array:
	var candidates: Array = _own_board_candidates()
	candidates.append_array(_opponent_board_candidates())
	return candidates


func _unused_add_board_domains(player: Dictionary) -> Array:
	var used := {}
	for board in player.get("boards", []):
		if typeof(board) != TYPE_DICTIONARY:
			continue
		var domain := String(board.get("domain", ""))
		if domain != "":
			used[domain] = true
	var open: Array = []
	for domain in ADD_BOARD_DOMAINS:
		if not used.has(String(domain)):
			open.append(String(domain))
	return open


func _stage_add_board(card: Dictionary, player: Dictionary) -> void:
	var open: Array = _unused_add_board_domains(player)
	if open.is_empty():
		_toast("Every board space is already open.")
		return
	_stage(card, "staged play", "Opens a board in a space you do not already have, so Composition can cross domains.", "Open board", true, _confirm_add_board.bind(String(card.get("id", ""))))
	if table != null and table.has_method("set_tray_choices"):
		table.call("set_tray_choices", open, open)


func _confirm_add_board(card_id: String) -> void:
	var payload := {
		"cardId": card_id,
		"target": {"kind": "none"},
	}
	if table != null and table.has_method("tray_choice"):
		var domain := String(table.call("tray_choice"))
		if domain != "":
			payload["domain"] = domain
	ConnectionManager.send_intent("play_card", payload)


## Live own boards that can take part in a composition. An empty expression
## has nothing to substitute. outer_domain, when set, drops boards in that
## same space — the server rejects same-domain composition.
func _composition_candidates(exclude_id: String = "", outer_domain: String = "") -> Array:
	var candidates: Array = []
	for candidate in _own_board_candidates(exclude_id):
		if String(candidate.get("expression", "")).strip_edges() == "":
			continue
		var domain := String(candidate.get("domain", ""))
		if outer_domain != "" and domain == outer_domain:
			continue
		candidates.append(candidate)
	return candidates


## Outers that still have at least one different-domain partner.
func _composition_outers() -> Array:
	var outers: Array = []
	for candidate in _composition_candidates():
		var domain := String(candidate.get("domain", ""))
		if _composition_candidates(String(candidate["id"]), domain).size() > 0:
			outers.append(candidate)
	return outers


## Own active boards as pick candidates — the only legal composition
## boards. exclude_id drops one board (the already-picked outer) from the
## inner pick so outer != inner, matching the server's distinct-boards
## rule (CompositionCommand: 'composition requires two distinct boards').
func _own_board_candidates(exclude_id: String = "") -> Array:
	var candidates: Array = []
	for board in GameModel.local_player().get("boards", []):
		if not bool(board.get("isActive", false)):
			continue
		var board_id: String = String(board.get("boardId", ""))
		if board_id == exclude_id:
			continue
		candidates.append({
			"kind": "self_board",
			"id": board_id,
			"owner": "You",
			"expression": String(board.get("expression", "")),
			"domain": String(board.get("domain", "")),
			"dimension": int(board.get("dimension", 0)),
		})
	return candidates


## A signature of the candidate set — a changed board list or expression
## rebuilds the option buttons; an unchanged one leaves them alone.
func _candidates_sig(candidates: Array) -> String:
	var parts: Array = []
	for candidate in candidates:
		parts.append("%s|%s|%s|%s" % [
			String(candidate["kind"]),
			String(candidate["id"]),
			String(candidate["expression"]),
			String(candidate.get("domain", "")),
		])
	return ";".join(parts)


func _opponent_board_candidates() -> Array:
	var candidates: Array = []
	for opp in GameModel.opponent_players():
		if typeof(opp) != TYPE_DICTIONARY:
			continue
		var owner := String(opp.get("displayName", ""))
		if owner == "":
			owner = "Opponent"
		for board in opp.get("boards", []):
			if bool(board.get("isActive", false)):
				candidates.append({
					"kind": "opp_board",
					"id": String(board.get("boardId", "")),
					"owner": owner,
					"ownerId": String(opp.get("sessionId", "")),
					"expression": String(board.get("expression", "")),
					"domain": String(board.get("domain", "")),
					"dimension": int(board.get("dimension", 0)),
				})
	return candidates


func _matrix_candidates(candidates: Array) -> Array:
	var matrices: Array = []
	for candidate in candidates:
		if String(candidate.get("domain", "")) == "matrix":
			matrices.append(candidate)
	return matrices


func _la_board_candidates() -> Array:
	var boards: Array = []
	for candidate in _all_board_candidates():
		var domain := String(candidate.get("domain", ""))
		if domain == "vector" or domain == "matrix":
			boards.append(candidate)
	return boards


func _is_2d_la_candidate(candidate: Dictionary) -> bool:
	var domain := String(candidate.get("domain", ""))
	if domain != "matrix" and domain != "vector":
		return false
	var dim := int(candidate.get("dimension", 0))
	if dim == 2:
		return true
	var expr := String(candidate.get("expression", "")).strip_edges()
	if domain == "vector":
		return expr.begins_with("[") and expr.count(",") == 1 and not expr.contains("],[")
	if domain == "matrix":
		return expr.count("],[") == 1 and expr.count(",") == 3
	return false


func _own_2d_la_candidates() -> Array:
	var boards: Array = []
	for candidate in _own_board_candidates():
		if _is_2d_la_candidate(candidate):
			boards.append(candidate)
	return boards


func _own_scalar_board_candidates() -> Array:
	var boards: Array = []
	for candidate in _own_board_candidates():
		var domain := String(candidate.get("domain", ""))
		if domain == "poly" or domain == "rational" or domain == "trig" or domain == "exp" or domain == "log":
			boards.append(candidate)
	return boards


func _board_target_candidates(card_type: String, card_id: String = "") -> Array:
	match card_type:
		"modular":
			return _own_board_candidates()
		"ntTheorem":
			return _opponent_board_candidates()
		"integrable":
			return _opponent_board_candidates()
		"transform":
			if card_id == "fcc-la-transform-001" or card_id == "":
				return _matrix_candidates(_own_board_candidates())
			return _own_2d_la_candidates()
		"continuity":
			return _own_scalar_board_candidates()
		"eigenvalue":
			return _matrix_candidates(_opponent_board_candidates())
		"inverse":
			return _matrix_candidates(_all_board_candidates())
		"linearSystem":
			return _matrix_candidates(_all_board_candidates())
		"rank":
			return _la_board_candidates()
	return []


func _begin_board_target_flow(card_id: String, card_type: String, candidates: Array) -> void:
	_target_flow = "board_target"
	_target_card_id = card_id
	_target_card_type = card_type
	_target_outer = {}
	_target_inner = {}
	_target_pick_sig = ""
	_pick_cancel.visible = true
	_show_board_pick(candidates)


func _send_simple_board_play(card_id: String, candidate: Dictionary) -> void:
	ConnectionManager.send_intent("play_card", {
		"cardId": card_id,
		"target": {"kind": String(candidate["kind"]), "id": String(candidate["id"])},
	})


func _play_or_pick_board_target(card_id: String, card_type: String) -> void:
	var candidates: Array = _board_target_candidates(card_type, card_id)
	if candidates.is_empty():
		_append_feed("No legal active board target")
		return
	if candidates.size() == 1:
		_send_simple_board_play(card_id, candidates[0])
		return
	_begin_board_target_flow(card_id, card_type, candidates)


## The prompt for whichever board step the flow is on.
func _board_pick_prompt() -> String:
	if _target_flow == "composition":
		if _target_outer.is_empty():
			return "Composition — pick the outer board:"
		return "Composition — pick an inner board in a different domain:"
	return "%s — pick a board:" % _target_card_type.capitalize()


func _show_board_pick(candidates: Array) -> void:
	if candidates.is_empty():
		var flow: String = _target_flow
		_cancel_target_flow()
		_append_feed(_flow_empty_hint(flow))
		return
	_target_pick_sig = _candidates_sig(candidates)
	_target_bar.visible = false
	_pick_cancel.visible = true
	local_panel.clear_picks()
	_clear_opponent_picks()
	var own_ids: Array = []
	var opp_ids: Array = []
	for candidate in candidates:
		if String(candidate["kind"]) == "opp_board":
			opp_ids.append(String(candidate["id"]))
		else:
			own_ids.append(String(candidate["id"]))
	var chosen := String(_target_outer.get("id", ""))
	local_panel.arm_board_picks(own_ids, chosen)
	for panel in _opponent_panels():
		if panel is PlayerPanel:
			(panel as PlayerPanel).arm_board_picks(opp_ids, chosen)


func _on_plate_picked(board_id: String) -> void:
	if _target_flow == "":
		return
	var pending: Variant = _pending_board_candidates()
	if pending == null:
		return
	for candidate in pending:
		if String(candidate["id"]) == board_id:
			_on_board_picked(candidate)
			return


func _on_letter_picked(_board_id: String, letter: String) -> void:
	if _target_flow == "":
		return
	_send_targeted_play(letter)


## Board-step advance: a VI strike's single pick IS the target and goes
## straight to the variable step; composition takes two picks — outer,
## then inner — before the variable step (over the OUTER board's vars).
func _on_board_picked(candidate: Dictionary) -> void:
	if _target_flow == "definite_integral":
		_target_outer = candidate
		_toast("Pick lower bound from hand, then upper. Numbers stay in hand.")
		_mark_hand_pick()
		return
	if _target_flow == "limit":
		_target_outer = candidate
		_mark_hand_pick()
		return
	if _target_flow == "board_target":
		_target_outer = candidate
		_send_targeted_play("")
		return
	if _target_flow == "composition":
		if _target_outer.is_empty():
			_target_outer = candidate
			_show_board_pick(_composition_candidates(String(candidate["id"]), String(candidate.get("domain", ""))))
			return
		_target_inner = candidate
		_offer_variable_pick(_target_outer)
		return
	_target_outer = candidate
	if _target_card_type == "derivative":
		_offer_derivative_term_choices(String(candidate.get("expression", "")))
	_offer_variable_pick(candidate)


## The variable step: the picked board's distinct variables decide whether
## buttons are needed — ≥2 shows them, exactly 1 auto-sends it, 0 omits
## `variable` (the server falls back to the board's own resolution).
func _offer_variable_pick(candidate: Dictionary) -> void:
	var variables: Array = _expression_variables(String(candidate["expression"]))
	if variables.size() >= 2:
		_show_variable_pick(variables, candidate)
	elif variables.size() == 1:
		_send_targeted_play(String(variables[0]))
	else:
		_send_targeted_play("")


## derivative keeps only the chosen variable's terms; limit strips it —
## the verb differs, so the prompt names it. Composition substitutes the
## chosen symbol inside the outer board.
func _show_variable_pick(variables: Array, candidate: Dictionary) -> void:
	_target_bar.visible = false
	_pick_cancel.visible = true
	local_panel.clear_picks()
	_clear_opponent_picks()
	var owner: PlayerPanel = local_panel
	if String(candidate["owner"]) != "You":
		var located := _locate_board(String(candidate.get("id", "")))
		owner = located.get("panel", opponent_panel) as PlayerPanel
		if owner == null:
			owner = opponent_panel
	owner.arm_board_picks([], String(candidate["id"]))
	owner.show_letters(String(candidate["id"]), variables)


## The wire shape (server NerdiClashGame.toCommandIntent): play_card with
## target.kind self_board/opp_board — plus secondaryBoardId for
## composition — and `variable` when a pick was needed.
func _send_targeted_play(variable: String) -> void:
	var payload: Dictionary = {
		"cardId": _target_card_id,
		"target": {"kind": String(_target_outer["kind"]), "id": String(_target_outer["id"])},
	}
	if _target_flow == "composition":
		payload["secondaryBoardId"] = String(_target_inner["id"])
	if variable != "":
		payload["variable"] = variable
	if _target_card_type == "limit":
		if _approach_card_id != "":
			payload["approachCardId"] = _approach_card_id
		else:
			payload["approach"] = 0
	if _target_card_type == "derivative":
		_apply_term_index(payload)
	ConnectionManager.send_intent("play_card", payload)
	_close_stage(false)
	_cancel_target_flow()


## The candidate list for the board step the flow is currently on — null
## once the picks have moved to the variable step (those buttons stay
## static; the picked board's expression was frozen by the pick).
func _pending_board_candidates() -> Variant:
	match _target_flow:
		"definite_integral":
			if _target_outer.is_empty():
				return _own_board_candidates()
		"limit":
			if _target_outer.is_empty():
				return _own_board_candidates()
		"integral":
			if _target_outer.is_empty():
				return _own_board_candidates()
		"board_target":
			if _target_outer.is_empty():
				return _board_target_candidates(_target_card_type, _target_card_id)
		"composition":
			if _target_outer.is_empty():
				return _composition_outers()
			if _target_inner.is_empty():
				return _composition_candidates(String(_target_outer["id"]), String(_target_outer.get("domain", "")))
		"vi_strike":
			if _target_outer.is_empty():
				return _all_board_candidates()
	return null


## Snapshot upkeep for a pending pick: cancel when the play window closed
## or the card left the hand; while still on a board step, rebuild the
## buttons only when the live candidate set changed (10 Hz snapshots would
## otherwise churn buttons under the cursor).
func _update_targeting_bar(local_player: Dictionary) -> void:
	if _target_card_id == "":
		return
	var phase: String = String(GameModel.state.get("phase", ""))
	if phase != "play" or not GameModel.is_local_turn() or not _hand_has_card(local_player.get("hand", []), _target_card_id):
		_cancel_target_flow()
		return
	var pending: Variant = _pending_board_candidates()
	if pending == null:
		return
	var candidates: Array = pending
	if _candidates_sig(candidates) != _target_pick_sig:
		_show_board_pick(candidates)


## Appends the Rematch button under the result/detail labels. Visible only
## while the overlay is up (its parent is hidden with it).
func _on_rematch_pressed() -> void:
	## Guard the flag on an actual send — send_intent drops silently when
	## the seat is gone, and a stuck "Waiting for opponent…" button never
	## recovers (the gameOver phase never ends to reset it).
	if not ConnectionManager.is_connected_to_room():
		return
	_rematch_voted = true
	ConnectionManager.send_intent("rematch")
	_render_game_over(String(GameModel.state.get("phase", "")), GameModel.state)


## The opponent's rematch vote — a persistent line on the overlay plus a
## transient hint, since the event can land between snapshots.
func _on_rematch_offered(actor_id: String) -> void:
	_opponent_wants_rematch = true
	var who := _seat_name(actor_id)
	if who == "" or who == "You":
		who = "Opponent"
	_append_feed("%s wants a rematch" % who)
	_render_from_model()


## Full-screen modal shown only in the gameOver phase. Compares the winning
## sessionId against this client's own to pick the outcome text.
func _render_game_over(phase: String, state: Dictionary) -> void:
	var is_over: bool = phase == "gameOver"
	if not is_over:
		game_over_overlay.visible = false
		game_over_overlay.modulate.a = 0.0
		game_over_overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_rematch_voted = false
		_opponent_wants_rematch = false
		_game_over_stung = false
		_pending_hit_board = ""
		return
	## A winning eval or showdown keeps the sheet up. The stamp waits for it.
	var hold := table != null and table.has_method("cinema_open") and bool(table.call("cinema_open"))

	var winner: Variant = state.get("winner", null)
	var winner_id: String = String(winner) if winner != null else ""
	var wire_reason: String = String(state.get("winReason", ""))
	if winner_id == "":
		game_over_result.text = "Draw"
		game_over_detail.text = "Twenty turns had no Evaluate." if wire_reason == "stalled" else "No winner this match."
	elif winner_id == GameModel.local_session_id:
		game_over_result.text = "You Win!"
		game_over_detail.text = "You won."
	else:
		game_over_result.text = "You Lose"
		game_over_detail.text = "%s won." % _seat_name(winner_id)

	if wire_reason == "singular_board":
		if winner_id == GameModel.local_session_id:
			if GameModel.opponent_players().size() > 1:
				game_over_detail.text = "You won. The last opposing board was destroyed."
			else:
				game_over_detail.text = "You won. The opponent's board was destroyed."
		elif winner_id != "":
			game_over_detail.text = "%s won. Your board was destroyed." % _seat_name(winner_id)
	elif wire_reason == "stalled":
		game_over_detail.text = "Twenty turns had no Evaluate."
	elif wire_reason == "hp_zero":
		game_over_detail.text += " HP reached zero."
	elif wire_reason == "variable_isolation":
		game_over_detail.text += " A board was isolated down to one letter."
	elif wire_reason == "force_eval_domination":
		game_over_detail.text += " Showdown domination."
	elif wire_reason == "undefined_integral_loss":
		game_over_detail.text += " An undefined evaluation destroyed the last board."
	elif wire_reason == "abandoned":
		game_over_detail.text += " The match was abandoned."

	if hold:
		game_over_overlay.visible = false
		game_over_overlay.modulate.a = 0.0
		game_over_overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
		return

	game_over_overlay.visible = true
	game_over_overlay.modulate.a = 1.0
	game_over_overlay.mouse_filter = Control.MOUSE_FILTER_STOP

	# The sting fires on the edge only — this renderer runs every snapshot.
	if not _game_over_stung:
		_game_over_stung = true
		Sfx.play("win" if winner_id == GameModel.local_session_id else "lose" if winner_id != "" else "draw_game")

	if _stalling_showdown and wire_reason != "stalled":
		game_over_detail.text += " Five turns had no Evaluate, so the server force-evaluated."
	if _opponent_wants_rematch:
		game_over_detail.text += " Another player wants a rematch."
	_rematch_button.disabled = _rematch_voted
	_rematch_button.text = "Waiting for other players…" if _rematch_voted else "Rematch"


## Updates the construction countdown, the defense banner, and the draw
## countdown every frame while those phases are active. turnDeadline is a
## server Unix-ms timestamp; remaining seconds are derived against the local
## clock and floored at zero. Draw only shows while a deadline is armed
## (turnDeadline > 0) — a pre-wave-15 server leaves it 0 and the label hides.
func _process(_delta: float) -> void:
	var phase: String = String(GameModel.state.get("phase", ""))
	if phase == "construction":
		construction_countdown.text = "%ds" % _deadline_seconds_left()
		var sheet = table.get("cons_sheet") if table != null else null
		if sheet != null and sheet.has_method("set_seconds"):
			sheet.set_seconds(_deadline_seconds_left())
	elif phase == "defense" and table.has_method("set_defense_timer"):
		table.set_defense_timer(_deadline_seconds_left(), 15)
	_draw_countdown_label.visible = false
	_play_countdown_label.visible = false


## Snapshot-root `mode` → "Mode: X" badge on the phase row; hidden before
## the first snapshot (no mode known yet) and after a leave/reset.
func _render_turn_hint(phase: String, is_mine: bool, local_player: Dictionary) -> void:
	var copy := _prompt_copy(phase, is_mine, local_player)
	var head := String(copy[0])
	var sub := String(copy[1])
	if _target_flow != "":
		sub = _target_hint_line()
	elif GameModel.selected_factor_card_id != "" and phase == "play" and is_mine:
		sub = _factor_hint_line(local_player)
	var quiet: int = int(GameModel.state.get("consecutive_no_eval_turns", 0))
	var warn_quiet: bool = quiet >= 3 and phase in ["draw", "play", "defense"] and _target_flow == ""
	if table != null and table.has_method("set_prompt"):
		table.call("set_prompt", head, sub, warn_quiet)
	elif _turn_hint_label != null:
		_turn_hint_label.text = head
		_turn_hint_label.visible = head != ""


func _bb_brass(inner: String) -> String:
	return "[color=#d3a04a][b]%s[/b][/color]" % inner


func _bb_red(inner: String) -> String:
	return "[color=#c2483a]%s[/color]" % inner


## Seam copy from nerdicard-table-v3.html HEAD. Seconds are the phase budget.
## The clock ring is the live countdown. Only their play phase swaps the line.
func _prompt_copy(phase: String, is_mine: bool, local_player: Dictionary) -> Array:
	var turn_id := String(GameModel.state.get("currentTurnPlayerId", ""))
	var opp := _seat_name(turn_id)
	if opp == "" or (opp == "You" and not is_mine):
		opp = _seat_name(String(GameModel.opponent_player().get("sessionId", "")))
	if opp == "":
		opp = "Opponent"
	var cap := int(GameModel.state.get("maxPlayers", 2))
	match phase:
		"waiting", "":
			if cap > 2:
				return ["Waiting for the table to fill", "the room stays open until %d players sit" % cap]
			return ["Waiting for a second player", "the room stays open until someone sits"]
		"construction":
			return ["Build your function", "choose a starting expression · 60s"]
		"draw":
			return [
				"Draw %s — tap two deck piles" % _bb_brass("2 cards"),
				"draw · the first accepted batch ends the step · 15s",
			]
		"play":
			if not is_mine:
				return [
					"%s is thinking…" % _bb_red(opp),
					"their play phase · nothing on your side is live · 30s",
				]
			if int(local_player.get("actionsUsedThisTurn", 0)) >= 2:
				return [
					"Out of actions — %s" % _bb_brass("end your turn"),
					"play · nothing further on your side is clickable",
				]
			return [
				"Play %s — one attack at most" % _bb_brass("2 actions"),
				"play · click a card to stage it · 30s",
			]
		"defense":
			return [
				"Answer the %s, or take it" % _bb_red("incoming attack"),
				"defense · one card may respond · 15s",
			]
		"resolution":
			return ["Resolving…", "resolution · automatic"]
		"gameOver":
			return ["Match over", ""]
		_:
			return ["", ""]


func _factor_hint_line(local_player: Dictionary) -> String:
	var factor_id: String = GameModel.selected_factor_card_id
	for card in local_player.get("hand", []):
		if String(card.get("id", "")) == factor_id:
			var sigil: String = String(CardButtonScript.CARD_SIGILS.get(factor_id, "×"))
			return "Factor ×%s armed — click an attack card. Click the factor again to cancel." % sigil
	return "Factor armed — click an attack card."


func _target_hint_line() -> String:
	if _target_flow == "board_target":
		return "Click the highlighted board for %s." % String(CardButtonScript.CARD_NAMES.get(_target_card_id, _target_card_type))
	if _target_flow == "vi_strike" and _target_outer.is_empty():
		return "Click a highlighted board on the table."
	if _target_flow == "vi_strike":
		return "Pick the letter that survives."
	if _target_outer.is_empty():
		return "Pick the outer board."
	if _target_inner.is_empty():
		return "Pick the inner board."
	return "Pick the letter to substitute."


## What this play step is missing before HP can move.
func _play_hint(local_player: Dictionary) -> String:
	if not _hand_has_eval_card(local_player):
		return "Drag a card up. Draw Evaluate from the action deck, then pin an Anchor."
	if GameModel.selected_variable_value_card_id == "":
		return "Drag an Anchor onto the pin, then press Evaluate."
	return "Press Evaluate, or drag it onto your spell. One letter scores 0."


func _hand_has_eval_card(local_player: Dictionary) -> bool:
	for card in local_player.get("hand", []):
		if String(card.get("subtype", "")) == "Eval":
			return true
	return false


func _render_mode_badge(state: Dictionary) -> void:
	var mode: String = String(state.get("mode", ""))
	_mode_badge_label.visible = mode != ""
	if mode == "":
		return
	_mode_badge_label.text = _mode_label(mode).to_upper()


## Per-player isolation countdown, only while state.mode is
## variable_isolation: variable_isolation_timers[sessionId] is the
## game-turns left before the isolation kill. The entry exists only while
## that player's countdown runs — hidden otherwise, so the badge
## disappears the turn an escape lands (server-side delete, not a guess).
## Player dicts carry sessionId on both seats (snapshot field, not
## privacy-stripped), so the same lookup serves local and opponent.
func _render_isolation_badges(state: Dictionary, local_player: Dictionary, opponent_player: Dictionary) -> void:
	var timers: Dictionary = state.get("variable_isolation_timers", {})
	if String(state.get("mode", "")) != "variable_isolation":
		timers = {}
	_render_isolation_badge(_isolation_badge_local, timers, local_player)
	_render_isolation_badge(_isolation_badge_opponent, timers, opponent_player)
	for panel in _opponent_panels():
		if panel is PlayerPanel:
			var seat: PlayerPanel = panel as PlayerPanel
			if seat == opponent_panel:
				continue
			var badge := seat.isolation_badge() if seat.has_method("isolation_badge") else null
			_render_isolation_badge(badge, timers, GameModel.player_by_session(seat.session_id))


func _render_isolation_badge(badge: Label, timers: Dictionary, player: Dictionary) -> void:
	if badge == null:
		return
	var session_id: String = String(player.get("sessionId", ""))
	var turns_left: Variant = timers.get(session_id) if session_id != "" else null
	var prev := String(badge.get_meta("iso_text", ""))
	badge.visible = turns_left != null
	if turns_left == null:
		badge.set_meta("iso_text", "")
		return
	badge.text = "isolated: %d turns left" % int(turns_left)
	badge.set_meta("iso_text", badge.text)
	if prev != "" and prev != badge.text:
		_pop_iso(badge)


## Returns the panel's new hp10 baseline, flashing a fading "+1.0"/"-2.0"
## beside the HP text when the snapshot moved it off the previously
## rendered value. prev == null — first render, or an empty player dict
## reset it (leave/seat teardown) — records the baseline without flashing.
func _render_hp_delta(badge: Label, player: Dictionary, prev_hp10: Variant) -> Variant:
	if player.is_empty():
		return null
	if badge == null:
		return int(player.get("hp10", 0))
	var hp10: int = int(player.get("hp10", 0))
	if prev_hp10 != null and hp10 != int(prev_hp10):
		_show_hp_delta(badge, hp10 - int(prev_hp10))
	return hp10


## Gains in math green, damage in low-HP red; hold briefly, then fade out.
## A retrigger mid-fade kills the old tween and restarts opaque.
func _show_hp_delta(badge: Label, delta10: int) -> void:
	if badge == null:
		return
	var delta: float = delta10 / 10.0
	badge.text = "+%.1f" % delta if delta > 0.0 else "%.1f" % delta
	badge.add_theme_color_override("font_color", MATH_GREEN if delta > 0.0 else HP_LOSS_RED)
	## Parked just right of the HP text — the badge is an HPLabel child, so
	## position is relative to it; measure the rendered string (the label's
	## VBox slot is full-width, far wider than the text itself).
	var hp_label := badge.get_parent() as Label
	hp_label.modulate = Color(1.6, 1.6, 1.3)
	var number_tween := create_tween()
	number_tween.tween_property(hp_label, "modulate", Color.WHITE, 0.25)
	_sting(MATH_GREEN if delta > 0.0 else HP_LOSS_RED)
	var text_w: float = hp_label.get_theme_font("font").get_string_size(
		hp_label.text, HORIZONTAL_ALIGNMENT_LEFT, -1, hp_label.get_theme_font_size("font_size")
	).x
	badge.position = Vector2(text_w + 8, 3)
	badge.self_modulate = Color(1, 1, 1)
	badge.visible = true
	var old_tween := _hp_delta_tweens.get(badge) as Tween
	if old_tween != null and old_tween.is_valid():
		old_tween.kill()
	var tween := create_tween()
	_hp_delta_tweens[badge] = tween
	tween.tween_property(badge, "self_modulate:a", 0.0, HP_DELTA_FADE_SEC).set_delay(HP_DELTA_HOLD_SEC)
	tween.tween_callback(badge.hide)


## Briefly over-brightens TurnPhaseLabel, then eases back to white so the
## phase's PHASE_COLORS font_color shows through again (wave-14 T4).
func _flash_phase_label() -> void:
	if _phase_flash_tween != null and _phase_flash_tween.is_valid():
		_phase_flash_tween.kill()
	turn_phase_label.self_modulate = PHASE_FLASH_COLOR
	_phase_flash_tween = create_tween()
	_phase_flash_tween.tween_property(turn_phase_label, "self_modulate", Color(1, 1, 1), PHASE_FLASH_SEC)
	var phase: String = String(GameModel.state.get("phase", ""))
	_sting(PHASE_COLORS.get(phase, PHASE_DEFAULT_COLOR))


func _render_deck_counts(local_player: Dictionary) -> void:
	## Preferred source is the per-player `deckCounts` object ({fcc, number,
	## action}) on the local player. Two fallbacks keep the label honest on
	## older snapshots: the state-level deckCounts map keyed
	## "<sessionId>_<deck>", then the private deck arrays (owner-visible via
	## @filter).
	var counts: Dictionary = local_player.get("deckCounts", {})
	var state_counts: Dictionary = GameModel.state.get("deckCounts", {})
	var sid: String = GameModel.local_session_id
	var fcc: int = int(counts.get("fcc", state_counts.get(sid + "_fcc", local_player.get("deckFCC", []).size())))
	var number: int = int(counts.get("number", state_counts.get(sid + "_number", local_player.get("deckNumber", []).size())))
	var action: int = int(counts.get("action", state_counts.get(sid + "_action", local_player.get("deckAction", []).size())))
	deck_count_label.text = "FCC: %d | Num: %d | Act: %d" % [fcc, number, action]
	if table != null and table.has_method("set_deck_counts"):
		table.call("set_deck_counts", fcc, number, action)


## card id -> button. Same idea as _board_row_cache: a 10 Hz snapshot must
## not queue_free every card or hover/focus dies.
var _hand_buttons: Dictionary = {}

func _rebuild_hand(local_player: Dictionary) -> void:
	var hand: Array = local_player.get("hand", [])
	var is_local_turn: bool = GameModel.is_local_turn()
	var phase: String = String(GameModel.state.get("phase", ""))
	## §6 two-action cap: the server enforces 'turn action limit reached';
	## mirroring it here just greys the hand out early. Anchor/factor cards
	## disable too — every intent they feed is action-counting anyway.
	var actions_used: int = int(local_player.get("actionsUsedThisTurn", 0))
	var can_play: bool = is_local_turn and phase == "play" and actions_used < 2
	## The defense target may only reach for reactive cards (shield/trap);
	## everyone else's hand is inert outside their own play phase.
	var defending: bool = phase == "defense" and _is_defense_target(GameModel.state)

	var seen: Dictionary = {}
	var index := 0
	var born: Array[String] = []
	for card in hand:
		var card_id: String = String(card.get("id", ""))
		if card_id == "":
			continue
		seen[card_id] = true
		var button = _hand_buttons.get(card_id)
		var is_new: bool = button == null or not is_instance_valid(button)
		if is_new:
			button = CardButtonScript.new()
			button.name = "HandCard_%s" % card_id
			hand_vbox.add_child(button)
			button.card_clicked.connect(_on_card_clicked)
			button.drag_started.connect(_on_card_drag_started)
			button.drag_finished.connect(_on_card_drag_finished)
			button.mouse_entered.connect(_on_card_mouse_entered.bind(card_id))
			button.mouse_exited.connect(_on_card_mouse_exited.bind(card_id))
			_hand_buttons[card_id] = button
			if _hand_primed:
				born.append(card_id)
		var card_type: String = String(card.get("cardType", ""))
		var subtype: String = String(card.get("subtype", ""))
		if button.get_parent() != hand_vbox:
			button.reparent(hand_vbox)
		if button.get_index() != index:
			hand_vbox.move_child(button, index)
		index += 1
		button.set_card(card)
		var playability: Dictionary = _card_playability(card_type, subtype, can_play, defending, phase)
		button.disabled = bool(playability["disabled"])
		button.set_dimmed(bool(playability.get("dim", playability["disabled"])))
		if button.has_method("set_playable"):
			button.set_playable(can_play and not bool(playability["disabled"]) and not bool(playability.get("dim", false)))
		button.set_role_hint(String(playability["hint"]))
		button.set_selected(
			card_id == _staged_card_id
			or card_id == GameModel.selected_factor_card_id
			or card_id == _target_card_id
		)

	_anchor_slot.visible = false
	_anchor_slot_label.visible = false
	_fit_hand(index)

	for card_id in _hand_buttons.keys():
		if seen.has(card_id):
			continue
		var gone: Node = _hand_buttons[card_id]
		if _hand_primed and phase in ["play", "defense", "resolution"] and is_instance_valid(gone):
			var dest := _play_land if _play_land_valid else local_panel.plate_point() - CardButtonScript.FACE_SIZE * 0.5
			var accent := _play_land_accent if _play_land_valid else Color(0.78, 0.64, 0.34)
			_play_land_valid = false
			_fly((gone as Control).get_global_rect().position, dest, accent)
		_hand_buttons.erase(card_id)
		if _inspector_card_id == card_id:
			_hide_card_inspector()
		if is_instance_valid(gone):
			gone.queue_free()

	if _hand_primed and not born.is_empty():
		for card_id in born:
			var from_deck := String(_fly_from.get(card_id, _fly_deck))
			_fly_from.erase(card_id)
			if from_deck == "":
				continue
			var origin: Vector2 = _deck_button(from_deck).get_global_rect().position
			var arrived: Node = _hand_buttons.get(card_id)
			if arrived is Control:
				_fly_after_layout(origin, arrived as Control)
		_fly_deck = ""
	_hand_primed = true


## A short hand keeps a gap so every face is readable. A long hand
## overlaps just enough to stay inside the tray beside End Turn.
func _fit_hand(_count: int) -> void:
	if hand_vbox.has_method("layout_cards"):
		hand_vbox.call("layout_cards")


## Caps match the server stalling counters (consecutive 5, global 20).
func _render_match_status(state: Dictionary, local_player: Dictionary, opponent_player: Dictionary) -> void:
	var phase: String = String(state.get("phase", ""))
	if phase == "" or phase == "waiting":
		_match_status_label.visible = false
		return
	_match_status_label.visible = false
	_match_status_label.text = "Discard — you: %s | opponent: %s" % [
		_graveyard_line(local_player),
		_graveyard_line(opponent_player),
	]


func _seat_name(session_id: String) -> String:
	if session_id == GameModel.local_session_id:
		return "You"
	var players: Dictionary = GameModel.state.get("players", {})
	var seated: Variant = players.get(session_id, {})
	if seated is Dictionary:
		var display_name: String = String(seated.get("displayName", ""))
		if display_name != "":
			return display_name
	return "Opponent"


func _style_quiet_clock() -> void:
	var bg := StyleBoxFlat.new()
	bg.bg_color = Color(0.1, 0.12, 0.13)
	bg.set_corner_radius_all(4)
	_quiet_clock.add_theme_stylebox_override("background", bg)
	var fill := StyleBoxFlat.new()
	fill.bg_color = Color(0.85, 0.62, 0.28)
	fill.set_corner_radius_all(4)
	_quiet_clock.add_theme_stylebox_override("fill", fill)


## Fills toward 5 turns with no Evaluate. The overlay is the server's game over.
func _render_quiet_clock(_phase: String, state: Dictionary) -> void:
	_quiet_clock.visible = false
	_quiet_clock_label.visible = false
	var quiet: int = int(state.get("consecutive_no_eval_turns", 0))
	var global_quiet: int = int(state.get("global_no_eval_turns", 0))
	_quiet_clock.max_value = 5
	_quiet_clock.value = mini(quiet, 5)
	_quiet_clock_label.text = "Stall %d/5 · %d/20" % [quiet, global_quiet]


func _graveyard_line(player: Dictionary) -> String:
	var names: PackedStringArray = []
	for card in player.get("graveyard", []):
		var card_name: String = String(card.get("name", card.get("id", "")))
		if card_name != "":
			names.append(card_name)
	return ", ".join(names) if names.size() > 0 else "empty"


## Hovering a hand card puts the decision-critical reading in the empty
## center of the table: the small hand face stays a stable click target,
## while this panel carries the large title, rules text, and current role.
func _on_card_mouse_entered(card_id: String) -> void:
	_show_card_inspector(card_id)


func _on_card_mouse_exited(card_id: String) -> void:
	if _inspector_card_id == card_id:
		_hide_card_inspector()


func _show_card_inspector(_card_id: String) -> void:
	# The card face already carries the name and the effect. The paper tray
	# owns the slot above the hand, so hover does not open a second sheet.
	pass


func _inspector_type_label(card_type: String, subtype: String) -> String:
	if subtype == "Anchor":
		return "Anchor · scoring fuel"
	if subtype == "Prime" or subtype == "Irrational":
		return "Number · attack factor"
	if card_type == "offensive" or card_type == "martialTheorem":
		return "Attack · action"
	if card_type == "shield" or card_type == "defense" or card_type == "trap":
		return "Defense · reactive"
	if subtype == "Eval":
		return "Action · evaluation"
	if card_type == "forceEval":
		return "Action · showdown"
	if card_type.begins_with("fcc") or card_type in ["addTerm", "derivative", "integral", "definiteIntegral", "limit", "continuity", "integrable", "modular", "ntTheorem", "vector", "matrix", "transform", "eigenvalue", "inverse", "rank", "linearSystem"]:
		return "FCC · board edit"
	return card_type if subtype == "" else "%s · %s" % [card_type, subtype]


func _hide_card_inspector() -> void:
	_inspector_card_id = ""
	if _card_inspector != null:
		_card_inspector.visible = false


## What a hand card should look like right now: clickable vs locked, plus a
## one-line role so Anchors/shields/numbers don't read as mystery plays.
func _card_playability(card_type: String, subtype: String, can_play: bool, defending: bool, phase: String) -> Dictionary:
	if defending:
		var reactive: bool = card_type == "shield" or card_type == "defense" or card_type == "trap"
		return {"disabled": not reactive, "hint": "" if reactive else "waits for a hit"}
	if not can_play:
		if phase == "draw":
			return {"disabled": true, "hint": "Wait for Play"}
		if phase == "play":
			return {"disabled": true, "hint": "Not your turn"}
		if phase == "gameOver":
			return {"disabled": true, "hint": "Match over"}
		return {"disabled": true, "hint": "Locked"}
	if subtype == "Anchor":
		return {"disabled": false, "hint": "Anchor"}
	if subtype == "Prime" or subtype == "Irrational":
		return {"disabled": false, "hint": "Select factor"}
	if card_type == "shield":
		return {"disabled": false, "dim": true, "hint": "waits for a hit"}
	if card_type == "trap":
		return {"disabled": false, "hint": "Set"}
	if subtype == "Eval":
		return {"disabled": false, "hint": "Evaluate"}
	if card_type == "forceEval":
		return {"disabled": false, "hint": "Showdown"}
	return {"disabled": false, "hint": "Play"}


## Routes a hand-card click to the right intent by cardType/subtype — the
## client does no rule validation, it only picks the intent shape the server
## contract expects (server/src/shared/messages.ts).
func _on_card_clicked(card_id: String) -> void:
	var local_player: Dictionary = GameModel.local_player()
	var hand: Array = local_player.get("hand", [])
	var clicked_card: Dictionary = {}
	for card in hand:
		if String(card.get("id", "")) == card_id:
			clicked_card = card
			break
	if clicked_card.is_empty():
		return
	## Bounded Flux: number-card clicks fill lower then upper bound instead
	## of cancelling the play or arming an attack factor.
	if _target_flow == "definite_integral" and _is_number_card(clicked_card) and card_id != _target_card_id:
		_on_definite_bound_picked(card_id)
		return
	## Limit Break: a number or anchor names the approach point and stays in hand.
	if _target_card_type == "limit" and _target_flow != "" and _is_limit_approach_card(clicked_card) and card_id != _target_card_id:
		_on_limit_approach_picked(card_id)
		return
	## A different card drops the previous board pick. The same card keeps
	## a pick that is already glowing.
	if _target_card_id != "" and _target_card_id != card_id:
		_cancel_target_flow()

	var state: Dictionary = GameModel.state
	var card_type: String = String(clicked_card.get("cardType", ""))
	var subtype: String = String(clicked_card.get("subtype", ""))
	var phase: String = String(state.get("phase", ""))

	## Defense window: only the attack target may answer, and only with a
	## reactive card (shield/trap per PlayDefenseCommand). The defense sheet
	## is the confirm step, so this send stays immediate.
	if phase == "defense" and _is_defense_target(state):
		if card_type == "shield" or card_type == "defense" or card_type == "trap":
			ConnectionManager.send_intent("play_defense", {
				"cardId": card_id,
				"targetTriggerId": String(state.get("pendingTriggerId", "")),
			})
		return

	if phase != "play" or not GameModel.is_local_turn():
		return
	if int(local_player.get("actionsUsedThisTurn", 0)) >= 2:
		_toast("No actions left — end your turn.")
		return

	## Anchors are fuel for Evaluate. They are not plays.
	if subtype == "Anchor":
		_toast("Anchors are spent through Evaluate, not played.")
		return

	if card_type == "shield":
		_toast("Shield answers an attack. Wait for the defense window.")
		return

	if subtype == "Eval":
		_pending_force_eval = false
		_open_anchor_sheet()
		return

	if card_type == "forceEval":
		_stage(clicked_card, "showdown", "Both live boards score. The higher result wins.", "Open anchors", true, _begin_showdown)
		return

	if _is_number_card(clicked_card):
		_stage(clicked_card, "number", "Arms this factor onto your next attack. It is not a play.", "Arm factor", true, _confirm_factor.bind(card_id))
		return

	if card_type == "offensive" or card_type == "martialTheorem":
		if bool(local_player.get("aggressiveActionUsedThisTurn", false)):
			_toast("Your one attack is already spent this turn.")
			return
		if GameModel.opponent_players().is_empty():
			_toast("No opponent to target.")
			return
		var note := "Hits their HP. They get a defense window."
		var factor_id: String = GameModel.selected_factor_card_id
		if factor_id != "" and _hand_has_card(hand, factor_id):
			note += " Factor %s is armed." % String(CardButtonScript.CARD_SIGILS.get(factor_id, "×"))
		_stage(clicked_card, "staged play · aggressive", note, "Play attack", true, _confirm_attack.bind(card_id, ""))
		return

	if card_type == "trap":
		if String(local_player.get("trapCardId", "")) != "" or bool(local_player.get("trapSet", false)):
			_toast("Trap slot already occupied.")
			return
		_stage(clicked_card, "staged play", "Sets a private trap. Opponents only see that one is armed.", "Set trap", true, _confirm_trap.bind(card_id))
		return

	if card_type == "vector" or card_type == "matrix":
		_stage(clicked_card, "staged play", "This play needs no board.", "Play", true, _confirm_none_play.bind(card_id))
		return

	if card_type in ["modular", "ntTheorem", "transform", "eigenvalue", "integrable", "inverse", "rank", "linearSystem", "continuity"]:
		_stage_board_target(clicked_card)
		return

	if card_type == "definiteIntegral":
		_stage_definite_integral(clicked_card)
		return

	if card_type == "composition":
		_stage_board_flow("composition", clicked_card, "Outer board first, then a live board in a different domain.")
		return

	if card_type == "addBoard":
		_stage_add_board(clicked_card, local_player)
		return

	if card_type == "limit":
		_stage_limit(clicked_card)
		return

	if card_type == "integral":
		_stage_integral(clicked_card)
		return

	if card_type == "derivative" and ConnectionManager.confirmed_mode == "variable_isolation":
		_stage_board_flow("vi_strike", clicked_card, "Click a glowing board, then the letter that survives. A term chip is optional; default is the whole function.")
		return

	var board_id: String = _first_active_board_id(local_player)
	var note_self := "Applies to your live board." if board_id != "" else "This play needs no board."
	if card_type == "derivative":
		note_self = "Applies to your live board. Pick one term, or keep the whole function."
	_stage(clicked_card, "staged play", note_self, "Play", true, _confirm_self_play.bind(card_id))
	if card_type == "derivative":
		_offer_derivative_term_choices(_board_expression(local_player, board_id))


func _update_action_button_states(local_player: Dictionary) -> void:
	var phase: String = String(GameModel.state.get("phase", ""))
	var is_local_turn: bool = GameModel.is_local_turn()

	## End Turn is only meaningful in the local play phase — enabling it in
	## waiting/construction/draw just earns a server rejection. Contextual
	## visibility keeps irrelevant controls out of the center of attention;
	## during defense the defender answers via the banner instead.
	var show_turn_actions: bool = is_local_turn and phase == "play"
	end_turn_button.visible = show_turn_actions
	end_turn_button.disabled = not show_turn_actions
	end_turn_button.text = "END TURN"

	var has_active_board: bool = _first_active_board_id(local_player) != ""
	var has_eval_card: bool = _hand_has_eval_card(local_player)
	var actions_used: int = int(local_player.get("actionsUsedThisTurn", 0))
	## evalLegal stays false until an anchor is selected, so it cannot gate
	## the button that opens the anchor sheet. The server still rejects a
	## bad eval_function.
	var can_open_eval := show_turn_actions and has_eval_card and has_active_board and actions_used < 2
	evaluate_button.visible = show_turn_actions
	evaluate_button.text = "EVALUATE"
	evaluate_button.disabled = not can_open_eval
	evaluate_button.tooltip_text = "Pick an anchor, then score the live board" if can_open_eval else "Needs your turn, a live board, the Evaluate card, and an action"
	_anchor_slot.visible = false
	action_buttons.visible = show_turn_actions

	## drawsRemaining is 2 while the local draw step is open, 0 otherwise.
	var draws_remaining: int = int(local_player.get("drawsRemaining", 0))
	var can_draw: bool = phase == "draw" and is_local_turn and draws_remaining > 0
	deck_buttons.visible = true
	deck_buttons.modulate = Color.WHITE
	draw_fcc_button.disabled = false
	draw_number_button.disabled = false
	draw_action_button.disabled = false
	_update_draw_button_labels()


## Deck faces stay ƒ / n / §. The armed pile glows. The seam hint carries
## the two-click contract: one pile twice, or two piles once.
func _update_draw_button_labels() -> void:
	var buttons: Dictionary = {
		"fcc": draw_fcc_button,
		"number": draw_number_button,
		"action": draw_action_button,
	}
	var can_draw: bool = (
		String(GameModel.state.get("phase", "")) == "draw"
		and GameModel.is_local_turn()
		and int(GameModel.local_player().get("drawsRemaining", 0)) > 0
	)
	for deck in buttons:
		var button: Button = buttons[deck]
		if not can_draw:
			button.tooltip_text = "Draw is only open during your Draw Phase"
		elif _armed_deck == "":
			button.tooltip_text = "Click twice for 2, or click a second pile for 1 and 1"
		elif _armed_deck == deck:
			button.tooltip_text = "Click again to draw 2 from this pile"
		else:
			button.tooltip_text = "Click to split: one from each pile"
	if table != null and table.has_method("mark_armed_deck"):
		table.call("mark_armed_deck", _armed_deck if can_draw else "")
	if _draw_hint_label != null:
		_draw_hint_label.text = ""
	if _draw_countdown_label != null:
		_draw_countdown_label.visible = false


func _on_draw_fcc_pressed() -> void:
	_send_draw("fcc")


func _on_draw_number_pressed() -> void:
	_send_draw("number")


func _on_draw_action_pressed() -> void:
	_send_draw("action")


func _send_draw(deck: String) -> void:
	## server/src/rooms/handlers.ts drawChoiceTotal() requires the sum of
	## deckChoices[].count to equal exactly 2 — draw_cards is not a
	## single-card-per-click intent. The first click only "arms" a deck; the
	## second sends — same deck draws 2, a different deck splits 1+1.
	## See report.md "Wave 5 inconsistencies".
	var phase: String = String(GameModel.state.get("phase", ""))
	if phase != "draw" or not GameModel.is_local_turn():
		return
	if int(GameModel.local_player().get("drawsRemaining", 0)) <= 0:
		return
	if _armed_deck == "":
		_armed_deck = deck
		_update_draw_button_labels()
		return
	var choices: Array
	if _armed_deck == deck:
		choices = [{"deck": deck, "count": 2}]
	else:
		choices = [{"deck": _armed_deck, "count": 1}, {"deck": deck, "count": 1}]
	_armed_deck = ""
	_update_draw_button_labels()
	if _choice_total(choices) != 2:
		return
	_fly_deck = deck
	ConnectionManager.send_intent("draw_cards", {
		"deckChoices": choices,
	})


func _on_end_turn_pressed() -> void:
	ConnectionManager.send_intent("end_turn", {})


func _choice_total(choices: Array) -> int:
	var total := 0
	for choice in choices:
		if choice is Dictionary:
			total += int(choice.get("count", 0))
	return total


func _deck_button(deck: String) -> Button:
	match deck:
		"fcc":
			return draw_fcc_button
		"number":
			return draw_number_button
		_:
			return draw_action_button


func _park_anchor(button: Control) -> void:
	if button.get_parent() != _anchor_slot:
		button.reparent(_anchor_slot)
	button.position = (_anchor_slot.size - CardButtonScript.FACE_SIZE) * 0.5
	_anchor_slot_label.visible = false


## Deal and summon travel. `from` and `to` are the ghost's top-left.
## The real card stays in the hand until the server removes it.
func _fly_after_layout(from: Vector2, card: Control) -> void:
	_fly_laid.call_deferred(from, card)


func _fly_laid(from: Vector2, card: Control) -> void:
	if not is_instance_valid(card):
		return
	_fly(from, card.get_global_rect().position)


func _fly(from: Vector2, to: Vector2, accent: Color = Color(0.78, 0.64, 0.34)) -> void:
	if from == Vector2.ZERO and to == Vector2.ZERO:
		return
	var ghost := _card_ghost(accent)
	ghost.global_position = from
	ghost.rotation = -0.28
	ghost.scale = Vector2(0.92, 0.92)
	ghost.pivot_offset = ghost.size * 0.5
	var mid := (from + to) * 0.5 + Vector2(0, -48)
	var tween := create_tween()
	tween.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tween.tween_property(ghost, "global_position", mid, 0.18)
	tween.parallel().tween_property(ghost, "rotation", 0.12, 0.18)
	tween.parallel().tween_property(ghost, "scale", Vector2(1.04, 1.04), 0.18)
	tween.tween_property(ghost, "global_position", to, 0.22)
	tween.parallel().tween_property(ghost, "rotation", 0.0, 0.22)
	tween.parallel().tween_property(ghost, "scale", Vector2.ONE, 0.22)
	tween.tween_property(ghost, "modulate:a", 0.0, 0.12)
	tween.tween_callback(ghost.queue_free)


func _pop_defense_banner() -> void:
	_defense_banner.pivot_offset = _defense_banner.custom_minimum_size * 0.5
	_defense_banner.scale = Vector2(0.982, 0.982)
	_defense_banner.rotation_degrees = 0.7
	_defense_banner.modulate.a = 1.0
	if _defense_pop != null and _defense_pop.is_valid():
		_defense_pop.kill()
	_defense_pop = create_tween()
	_defense_pop.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	_defense_pop.tween_property(_defense_banner, "scale", Vector2.ONE, 0.38)
	_defense_pop.parallel().tween_property(_defense_banner, "rotation_degrees", 0.0, 0.38)
	_sting(Color(0.95, 0.55, 0.28))


func _sting(tint: Color) -> void:
	if _playmat != null and _playmat.has_method("sting"):
		_playmat.call("sting", tint)


func _table_fx() -> TableFx:
	if table != null and table.get("fx") != null:
		return table.fx as TableFx
	return null


func _fx_attack(damage: float, target_id := "") -> void:
	var fx := _table_fx()
	if fx == null:
		return
	var hits_local := target_id == GameModel.local_session_id
	if target_id == "":
		hits_local = not GameModel.is_local_turn()
	var defender: PlayerPanel = local_panel if hits_local else _panel_for_session(target_id)
	if defender == null:
		defender = opponent_panel
	if defender == null:
		return
	var source_id := String(GameModel.state.get("pendingAttackSourceId", ""))
	var attacker: PlayerPanel = _panel_for_session(source_id) if source_id != "" else null
	if attacker == null:
		attacker = opponent_panel if hits_local else local_panel
	var index := 0
	if _pending_hit_board != "" and defender.has_method("index_for_board"):
		var named := int(defender.call("index_for_board", _pending_hit_board))
		if named >= 0:
			index = named
	_pending_hit_board = ""
	var from_pt := attacker.plate_point()
	var to_pt := defender.point_for_index(index) if defender.has_method("point_for_index") else defender.plate_point()
	fx.slash(from_pt, to_pt)
	if damage <= 0.0:
		fx.float_num(to_pt, "0", "neutral")
	else:
		fx.float_num(to_pt, "−%.1f" % damage, "dmg")
		fx.shake(table.get_node_or_null("Shell/Main") as Control)
		if defender.has_method("hit_shake"):
			defender.hit_shake(index)
		if defender.has_method("_hurt_pop"):
			defender._hurt_pop()


func _fx_eval(is_local: bool, gain: float, index := 0) -> void:
	var panel: PlayerPanel = local_panel if is_local else opponent_panel
	if panel == null:
		return
	_mark_eval(panel, index, "+%.1f" % gain, true)
	_sting(ReadingRoom.BRASS)


func _fx_play(is_local: bool) -> void:
	var fx := _table_fx()
	if fx == null:
		return
	var at := hand_vbox.get_global_rect().get_center()
	if not is_local:
		var actor_panel := _panel_for_session(String(GameModel.state.get("currentTurnPlayerId", "")))
		if actor_panel == null:
			actor_panel = opponent_panel
		if actor_panel != null:
			at = actor_panel.plate_point()
	fx.sparks(at, 10)


func _fx_sparks_at(at: Vector2) -> void:
	var fx := _table_fx()
	if fx:
		fx.sparks(at)


func _fx_win() -> void:
	var fx := _table_fx()
	if fx:
		fx.confetti()


## Card-back ghost. Not the hand button, so the cursor card is never freed.
func _card_ghost(accent: Color) -> Control:
	var ghost := Panel.new()
	ghost.custom_minimum_size = CardButtonScript.FACE_SIZE
	ghost.size = CardButtonScript.FACE_SIZE
	ghost.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ghost.z_index = 40
	ghost.add_theme_stylebox_override("panel", ReadingRoom.shadow_only(4.0, true))
	ReadingRoom.dress_paper(ghost, 4.0, 3.0, 24.0, 1.0)
	var stock := ghost.get_node_or_null("PaperStock") as ColorRect
	if stock != null:
		var mat := stock.material as ShaderMaterial
		if mat:
			mat.set_shader_parameter("stripe", accent)
	var mark := Label.new()
	mark.text = "∑"
	mark.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	mark.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	mark.set_anchors_preset(Control.PRESET_FULL_RECT)
	mark.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ReadingRoom.apply_label(mark, ReadingRoom.serif_italic(), 36, accent)
	ghost.add_child(mark)
	table.add_child(ghost)
	return ghost


func _dress_chrome() -> void:
	var title := get_node_or_null("CanvasLayer/Lobby/Margin/Column/Title") as Label
	if title != null:
		title.add_theme_font_size_override("font_size", 68)
		title.add_theme_color_override("font_color", Color(0.97, 0.9, 0.72))
		title.add_theme_constant_override("outline_size", 10)
		title.add_theme_color_override("font_outline_color", Color(0.12, 0.08, 0.03, 0.9))
	var blurb := get_node_or_null("CanvasLayer/Lobby/Margin/Column/Blurb") as Label
	if blurb != null:
		blurb.add_theme_color_override("font_color", Color(0.82, 0.8, 0.72))
		blurb.add_theme_font_size_override("font_size", 18)
	for field in [ip_line_edit, _name_line_edit, _room_line_edit]:
		field.add_theme_stylebox_override("normal", _field_style(false))
		field.add_theme_stylebox_override("focus", _field_style(true))
		field.add_theme_color_override("font_color", Color(0.96, 0.94, 0.88))
	_paint_button(connect_button, ReadingRoom.BRASS, ReadingRoom.BRASS_2)
	connect_button.add_theme_color_override("font_color", Color(0.102, 0.071, 0.024))
	_paint_button(_refresh_rooms_button, ReadingRoom.PANEL_3, ReadingRoom.LINE_LIT)
	_style_line_button(end_turn_button)
	end_turn_button.text = "END TURN"
	_style_brass_command(evaluate_button)
	evaluate_button.text = "EVALUATE"
	_paint_button(_leave_button, ReadingRoom.PANEL_3, ReadingRoom.LINE_LIT)
	_paint_button(_rematch_button, ReadingRoom.RED, ReadingRoom.RED_2)
	_stack_button(draw_fcc_button, ReadingRoom.PAPER_2, ReadingRoom.EDGE_FCC)
	_stack_button(draw_number_button, ReadingRoom.PAPER_2, ReadingRoom.EDGE_NUMBER)
	_stack_button(draw_action_button, ReadingRoom.PAPER_2, ReadingRoom.EDGE_ACTION)
	_anchor_slot.add_theme_stylebox_override("panel", _slot_style())
	ReadingRoom.dress_sheet(construction_panel, 4.0)


func _field_style(focused: bool) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = ReadingRoom.PANEL_3
	sb.border_color = ReadingRoom.BRASS if focused else ReadingRoom.LINE_LIT
	sb.set_border_width_all(1 if not focused else 2)
	sb.set_corner_radius_all(3)
	sb.set_content_margin_all(10)
	return sb


func _style_brass_command(button: Button) -> void:
	var fill := ReadingRoom.brass_button()
	var hover := ReadingRoom.brass_button()
	hover.bg_color = ReadingRoom.BRASS.lightened(0.08)
	var ink := Color(0.102, 0.071, 0.024)
	button.add_theme_stylebox_override("normal", fill)
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", fill)
	button.add_theme_stylebox_override("focus", fill)
	button.add_theme_stylebox_override("disabled", ReadingRoom.pit_disabled())
	button.add_theme_color_override("font_color", ink)
	button.add_theme_color_override("font_hover_color", ink)
	button.add_theme_color_override("font_pressed_color", ink)
	button.add_theme_color_override("font_disabled_color", ReadingRoom.CHALK_3)
	button.add_theme_font_override("font", ReadingRoom.mono_medium())
	button.add_theme_font_size_override("font_size", 11)
	if not button.has_meta("cmd_lift"):
		button.set_meta("cmd_lift", true)
		ReadingRoom.wrap_for_lift(button)
		button.mouse_entered.connect(func() -> void:
			if not button.disabled:
				ReadingRoom.lift_y(button, -1.0, 0.16)
		)
		button.mouse_exited.connect(func() -> void:
			ReadingRoom.lift_y(button, 0.0, 0.16)
		)


func _style_line_button(button: Button) -> void:
	var line := ReadingRoom.ink_button()
	var hover := ReadingRoom.ink_button()
	hover.bg_color = ReadingRoom.PIT
	hover.border_color = ReadingRoom.CHALK_3
	button.add_theme_stylebox_override("normal", line)
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", hover)
	button.add_theme_stylebox_override("focus", line)
	button.add_theme_stylebox_override("disabled", ReadingRoom.pit_disabled())
	button.add_theme_color_override("font_color", ReadingRoom.CHALK_2)
	button.add_theme_color_override("font_hover_color", ReadingRoom.CHALK)
	button.add_theme_color_override("font_pressed_color", ReadingRoom.CHALK)
	button.add_theme_color_override("font_disabled_color", ReadingRoom.CHALK_3)
	button.add_theme_font_override("font", ReadingRoom.mono_medium())
	button.add_theme_font_size_override("font_size", 11)


func _paint_button(button: Button, fill: Color, edge: Color) -> void:
	button.add_theme_color_override("font_color", Color(0.98, 0.96, 0.9))
	button.add_theme_stylebox_override("normal", _metal(fill, edge, false))
	button.add_theme_stylebox_override("hover", _metal(fill.lightened(0.12), edge.lightened(0.1), false))
	button.add_theme_stylebox_override("pressed", _metal(fill.darkened(0.15), edge, false))
	button.add_theme_stylebox_override("focus", _metal(fill, edge, false))
	button.add_theme_stylebox_override("disabled", ReadingRoom.pit_disabled())


func _stack_button(button: Button, _fill: Color, edge: Color) -> void:
	button.add_theme_color_override("font_color", edge)
	button.add_theme_color_override("font_hover_color", edge.lightened(0.12))
	button.add_theme_color_override("font_pressed_color", edge)
	button.add_theme_color_override("font_disabled_color", edge)
	ReadingRoom.dress_paper(button, 3.0, 3.0, 9.0, 0.0)
	var stripe := button.get_node_or_null("PaperStripe") as ColorRect
	if stripe != null:
		stripe.color = edge
	if button.has_meta("paper_mat"):
		var mat := button.get_meta("paper_mat") as ShaderMaterial
		if mat != null:
			mat.set_shader_parameter("stripe", edge)


func _metal(fill: Color, edge: Color, stack: bool) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = fill
	sb.border_color = edge
	sb.set_border_width_all(1)
	if stack:
		sb.border_width_left = 3
	sb.set_corner_radius_all(3)
	sb.content_margin_left = 10
	sb.content_margin_right = 10
	sb.content_margin_top = 8
	sb.content_margin_bottom = 8
	sb.shadow_color = Color(0, 0, 0, 0.45)
	sb.shadow_size = 8
	sb.shadow_offset = Vector2(0, 4)
	return sb


func _slot_style() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = ReadingRoom.PAPER_2
	sb.border_color = ReadingRoom.PLUM
	sb.set_border_width_all(2)
	sb.set_corner_radius_all(4)
	sb.corner_detail = 12
	sb.anti_aliasing = true
	sb.content_margin_left = 4
	sb.content_margin_right = 4
	sb.content_margin_top = 4
	sb.content_margin_bottom = 4
	sb.shadow_color = Color(0, 0, 0, 0.45)
	sb.shadow_size = 10
	sb.shadow_offset = Vector2(0, 6)
	return sb


const DropPadScript = preload("res://scripts/DropPad.gd")


func _arm_drop_pads() -> void:
	_arm_pad(_anchor_slot, "anchor")
	_arm_pad(_defense_banner, "defense")


func _arm_pad(node: Control, zone: String) -> void:
	node.set_script(DropPadScript)
	node.zone_name = zone


## True when this dragged card may land on `zone`.
## Zones: self (your spell), opp (their spell), anchor (the pin), defense.
func drop_zone_allows(zone: String, data: Variant) -> bool:
	if typeof(data) != TYPE_DICTIONARY:
		return false
	if String(data.get("kind", "")) != "nerdcard":
		return false
	var card_id := String(data.get("card_id", ""))
	var button: Variant = _hand_buttons.get(card_id)
	if button == null or not is_instance_valid(button):
		return false
	if bool(button.disabled):
		return false
	return _zones_for_button(button).has(zone)


func receive_card_drop(zone: String, data: Variant) -> void:
	if typeof(data) != TYPE_DICTIONARY:
		return
	var card_id := String(data.get("card_id", ""))
	var button: Variant = _hand_buttons.get(card_id)
	if button == null or not is_instance_valid(button):
		return
	var origin: Vector2 = get_global_mouse_position() - CardButtonScript.FACE_SIZE * 0.5
	_slam(origin, _zone_point(zone) - CardButtonScript.FACE_SIZE * 0.5, _zone_tint(zone))
	_on_card_clicked(card_id)


func _on_card_drag_started(card_id: String) -> void:
	var button: Variant = _hand_buttons.get(card_id)
	if button == null:
		return
	var zones: Array = _zones_for_button(button)
	local_panel.set_drop_glow(zones.has("self"))
	for panel in _opponent_panels():
		if panel is PlayerPanel:
			(panel as PlayerPanel).set_drop_glow(zones.has("opp"))
	_pad_glow(_anchor_slot, zones.has("anchor"))
	_pad_glow(_defense_banner, zones.has("defense"))


func _on_card_drag_finished(card_id: String, success: bool, at: Vector2) -> void:
	_clear_drop_glow()
	if success:
		return
	var button: Variant = _hand_buttons.get(card_id)
	if button is Control and is_instance_valid(button):
		_fly(at - CardButtonScript.FACE_SIZE * 0.5, (button as Control).get_global_rect().position)


func _clear_drop_glow() -> void:
	local_panel.set_drop_glow(false)
	for panel in _opponent_panels():
		if panel is PlayerPanel:
			(panel as PlayerPanel).set_drop_glow(false)
	_pad_glow(_anchor_slot, false)
	_pad_glow(_defense_banner, false)


func _pad_glow(node: Control, on: bool) -> void:
	node.modulate = Color(1.25, 1.1, 0.75) if on else Color.WHITE


func _zones_for_button(button: CardButton) -> Array:
	var phase := String(GameModel.state.get("phase", ""))
	var type_name := button.card_type
	var subtype := button.card_subtype
	if phase == "defense":
		if _is_defense_target(GameModel.state) and (type_name == "shield" or type_name == "trap"):
			return ["defense"]
		return []
	if subtype == "Anchor" or button.card_id.begins_with("vvc-"):
		return ["anchor"]
	if subtype == "Prime" or subtype == "Irrational" or button.card_id.begins_with("num-"):
		return ["opp"]
	if type_name in ["offensive", "martialTheorem", "ntTheorem", "eigenvalue", "integrable"]:
		return ["opp"]
	if type_name == "rank" or type_name == "inverse" or type_name == "linearSystem":
		return ["self", "opp"]
	if (type_name == "derivative" or type_name == "limit") and ConnectionManager.confirmed_mode == "variable_isolation":
		return ["self", "opp"]
	return ["self"]


func _zone_point(zone: String) -> Vector2:
	match zone:
		"opp":
			return opponent_panel.plate_point()
		"anchor":
			return _anchor_slot.get_global_rect().get_center()
		"defense":
			return _defense_banner.get_global_rect().get_center()
		_:
			return local_panel.plate_point()


func _zone_tint(zone: String) -> Color:
	match zone:
		"opp":
			return SEAT_RUST
		"anchor":
			return Color(0.86, 0.58, 0.28)
		"defense":
			return Color(0.95, 0.55, 0.28)
		_:
			return SEAT_TEAL


func _slam(from: Vector2, to: Vector2, accent: Color) -> void:
	var ghost := _card_ghost(accent)
	ghost.global_position = from
	ghost.rotation = -0.12
	ghost.scale = Vector2(1.12, 1.12)
	ghost.pivot_offset = ghost.size * 0.5
	var tween := create_tween()
	tween.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tween.tween_property(ghost, "global_position", to, 0.1)
	tween.parallel().tween_property(ghost, "rotation", 0.0, 0.1)
	tween.parallel().tween_property(ghost, "scale", Vector2(1.24, 1.24), 0.08)
	tween.tween_property(ghost, "scale", Vector2.ONE, 0.08)
	tween.parallel().tween_property(ghost, "modulate:a", 0.0, 0.1)
	tween.tween_callback(ghost.queue_free)
	_sting(accent)
	Sfx.play("summon")


## Sends eval_function against the first active board with the selected
## Anchor card. Shared by the Evaluate button and clicking the 'Eval'
## action card itself. Returns false when prerequisites are unmet.
func _try_send_eval() -> bool:
	var board_id: String = _first_active_board_id(GameModel.local_player())
	var vvc_id: String = GameModel.selected_variable_value_card_id
	if board_id == "" or vvc_id == "":
		return false
	ConnectionManager.send_intent("eval_function", {
		"boardId": board_id,
		"variableValueCardId": vvc_id,
	})
	GameModel.selected_variable_value_card_id = ""
	return true


func _on_evaluate_pressed() -> void:
	_pending_force_eval = false
	_open_anchor_sheet()


func _bind_moved_labels() -> void:
	if table != null:
		_turn_hint_label = table.find_child("TurnHint", true, false) as RichTextLabel
	if local_panel != null:
		_hp_delta_local = local_panel.find_child("HpDelta", true, false) as Label
	if opponent_panel != null:
		_hp_delta_opponent = opponent_panel.find_child("HpDelta", true, false) as Label


func _toast(message: String, bad := true) -> void:
	var fx := _table_fx()
	if fx != null and message != "":
		fx.toast(message, bad)


func _stage(card: Dictionary, kind: String, note: String, confirm: String, enabled: bool, action: Callable) -> void:
	_staged_card_id = String(card.get("id", ""))
	_stage_confirm = action
	var title := String(card.get("name", CardButtonScript.CARD_NAMES.get(_staged_card_id, _staged_card_id)))
	var desc := String(CardButtonScript.CARD_EFFECTS.get(_staged_card_id, ""))
	if table != null and table.has_method("open_tray"):
		table.call("open_tray", kind, title, desc, note, confirm, enabled)
	_mark_hand_pick()


func _on_tray_confirmed() -> void:
	var action := _stage_confirm
	_close_stage(false)
	if action.is_valid():
		action.call()


func _on_tray_cancelled() -> void:
	_close_stage(true)


func _close_stage(cancel_flow: bool) -> void:
	_staged_card_id = ""
	_stage_confirm = Callable()
	if table != null and table.has_method("close_tray"):
		table.call("close_tray")
	if cancel_flow and _target_flow != "":
		_cancel_target_flow()
	_mark_hand_pick()


func _retire_stage(phase: String, is_mine: bool, local_player: Dictionary) -> void:
	if _staged_card_id == "":
		return
	var gone := not _hand_has_card(local_player.get("hand", []), _staged_card_id)
	if phase != "play" or not is_mine or gone:
		_close_stage(true)


func _mark_hand_pick() -> void:
	for card_id in _hand_buttons.keys():
		var button: Node = _hand_buttons[card_id]
		if button == null or not is_instance_valid(button) or not button.has_method("set_selected"):
			continue
		button.call(
			"set_selected",
			String(card_id) == _staged_card_id
			or String(card_id) == GameModel.selected_factor_card_id
			or String(card_id) == _target_card_id
			or String(card_id) == _bound_lower_id
			or String(card_id) == _bound_upper_id
			or String(card_id) == _approach_card_id
		)


func _confirm_factor(card_id: String) -> void:
	if GameModel.selected_factor_card_id == card_id:
		GameModel.selected_factor_card_id = ""
	else:
		GameModel.selected_factor_card_id = card_id
	_mark_hand_pick()


func _confirm_attack(card_id: String, target_id: String = "") -> void:
	var opps: Array = GameModel.opponent_players()
	if opps.is_empty():
		_toast("No opponent to target.")
		return
	if target_id == "" and opps.size() > 1:
		_offer_attack_targets(card_id, opps)
		return
	var opponent_id := target_id
	if opponent_id == "":
		opponent_id = String(opps[0].get("sessionId", ""))
	if opponent_id == "":
		_toast("No opponent to target.")
		return
	if _target_bar != null:
		_target_bar.visible = false
	var payload: Dictionary = {
		"cardId": card_id,
		"target": {"kind": "opp", "id": opponent_id},
	}
	var factor_id := GameModel.selected_factor_card_id
	var hand: Array = GameModel.local_player().get("hand", [])
	if factor_id != "" and _hand_has_card(hand, factor_id):
		payload["numberFactorCardIds"] = [factor_id]
	ConnectionManager.send_intent("play_card", payload)
	GameModel.selected_factor_card_id = ""


func _offer_attack_targets(card_id: String, opps: Array) -> void:
	if _target_bar == null or _target_options == null:
		_confirm_attack(card_id, String(opps[0].get("sessionId", "")))
		return
	_target_label.text = "Hit whom?"
	for child in _target_options.get_children():
		child.queue_free()
	for opp in opps:
		if typeof(opp) != TYPE_DICTIONARY:
			continue
		var sid := String(opp.get("sessionId", ""))
		if sid == "":
			continue
		var btn := Button.new()
		btn.text = _seat_name(sid)
		btn.pressed.connect(_confirm_attack.bind(card_id, sid))
		_target_options.add_child(btn)
	_target_bar.visible = true


func _confirm_trap(card_id: String) -> void:
	ConnectionManager.send_intent("set_trap", {"cardId": card_id})


func _confirm_none_play(card_id: String) -> void:
	ConnectionManager.send_intent("play_card", {
		"cardId": card_id,
		"target": {"kind": "none"},
	})


func _hand_bound_number_ids(hand: Array, exclude_id: String) -> Array:
	var ids: Array = []
	for card in hand:
		if typeof(card) != TYPE_DICTIONARY:
			continue
		var cid := String(card.get("id", ""))
		if cid == "" or cid == exclude_id:
			continue
		if _is_number_card(card):
			ids.append(cid)
	return ids


func _is_limit_approach_card(card: Dictionary) -> bool:
	if String(card.get("subtype", "")) == "Anchor":
		return true
	return _is_number_card(card)


func _stage_integral(card: Dictionary) -> void:
	var card_id := String(card.get("id", ""))
	var card_type := String(card.get("cardType", ""))
	var boards: Array = _own_board_candidates()
	if boards.is_empty():
		_toast("No legal active board target.")
		return
	var only: Dictionary = boards[0]
	var vars: Array = _expression_variables(String(only.get("expression", ""))) if boards.size() == 1 else []
	## One board, one letter: the existing Play confirm. Extra boards or
	## letters need the pick path so §7.1 can name the variable of integration.
	if boards.size() == 1 and vars.size() < 2:
		_stage(card, "staged play", "Applies to your live board.", "Play", true, _confirm_self_play.bind(card_id))
		return
	_target_flow = "integral"
	_target_card_id = card_id
	_target_card_type = card_type
	_target_outer = {}
	_target_inner = {}
	_target_pick_sig = ""
	_pick_cancel.visible = true
	if boards.size() > 1:
		_show_board_pick(boards)
		_stage(card, "staged play", "Click your board, then the letter to integrate. Default is the first letter.", "Play", false, Callable())
		return
	_target_outer = only
	_stage(card, "staged play", "Click the letter to integrate.", "Play", false, Callable())
	_offer_variable_pick(only)


func _stage_limit(card: Dictionary) -> void:
	_approach_card_id = ""
	if ConnectionManager.confirmed_mode == "variable_isolation":
		_stage_board_flow(
			"vi_strike",
			card,
			"Click a glowing board, then the letter. Approach is → 0, or click a number/anchor first. The point stays in hand."
		)
		return
	var card_id := String(card.get("id", ""))
	var card_type := String(card.get("cardType", ""))
	var boards: Array = _own_board_candidates()
	_target_flow = "limit"
	_target_card_id = card_id
	_target_card_type = card_type
	_target_outer = {}
	_target_inner = {}
	_target_pick_sig = ""
	_pick_cancel.visible = true
	if boards.size() > 1:
		_show_board_pick(boards)
		_stage(card, "staged play", "Click your board, then → 0 or a number/anchor as the point. The point stays in hand.", "→ 0", true, _confirm_limit_zero)
		return
	if boards.size() == 1:
		_target_outer = boards[0]
	_stage(card, "staged play", "→ 0 is built in. Or click a number/anchor in hand as the point (it stays).", "→ 0", true, _confirm_limit_zero)
	_mark_hand_pick()


func _on_limit_approach_picked(card_id: String) -> void:
	_approach_card_id = card_id
	_mark_hand_pick()
	if _target_flow == "limit":
		_send_limit_play("")
		return
	_toast("Approach set. The number stays in hand.")


func _confirm_limit_zero() -> void:
	_send_limit_play("")


func _send_limit_play(variable: String) -> void:
	var board_id := String(_target_outer.get("id", ""))
	if board_id == "":
		board_id = _first_active_board_id(GameModel.local_player())
	var target: Dictionary = {"kind": "self_board", "id": board_id} if board_id != "" else {"kind": "none"}
	var payload: Dictionary = {
		"cardId": _target_card_id,
		"target": target,
	}
	if variable != "":
		payload["variable"] = variable
	if _approach_card_id != "":
		payload["approachCardId"] = _approach_card_id
	else:
		payload["approach"] = 0
	ConnectionManager.send_intent("play_card", payload)
	_close_stage(false)
	_cancel_target_flow()


func _stage_definite_integral(card: Dictionary) -> void:
	var card_id := String(card.get("id", ""))
	var card_type := String(card.get("cardType", ""))
	var hand: Array = GameModel.local_player().get("hand", [])
	if _hand_bound_number_ids(hand, card_id).size() < 2:
		_toast("Need two number cards in hand as bounds.")
		return
	var boards: Array = _own_board_candidates()
	_target_flow = "definite_integral"
	_target_card_id = card_id
	_target_card_type = card_type
	_target_outer = {}
	_target_inner = {}
	_target_pick_sig = ""
	_bound_lower_id = ""
	_bound_upper_id = ""
	_pick_cancel.visible = true
	if boards.size() > 1:
		_show_board_pick(boards)
		_stage(card, "staged play", "Click your board, then lower and upper number cards. Bounds stay in hand.", "Play", false, Callable())
		return
	if boards.size() == 1:
		_target_outer = boards[0]
	_stage(card, "staged play", "Click lower bound, then upper bound. Numbers stay in hand.", "Play", false, Callable())
	_mark_hand_pick()


func _on_definite_bound_picked(card_id: String) -> void:
	if _bound_lower_id == "":
		_bound_lower_id = card_id
		_toast("Lower bound set. Pick a different number card as the upper bound.")
		_mark_hand_pick()
		return
	if card_id == _bound_lower_id:
		_toast("Bounds must be two different cards.")
		return
	_bound_upper_id = card_id
	_send_definite_integral_play()


func _send_definite_integral_play() -> void:
	if _bound_lower_id == "" or _bound_upper_id == "":
		return
	var board_id := String(_target_outer.get("id", ""))
	if board_id == "":
		board_id = _first_active_board_id(GameModel.local_player())
	var target: Dictionary = {"kind": "self_board", "id": board_id} if board_id != "" else {"kind": "none"}
	ConnectionManager.send_intent("play_card", {
		"cardId": _target_card_id,
		"target": target,
		"lowerCardId": _bound_lower_id,
		"upperCardId": _bound_upper_id,
	})
	_close_stage(false)
	_cancel_target_flow()


func _confirm_self_play(card_id: String) -> void:
	var board_id := _first_active_board_id(GameModel.local_player())
	var target: Dictionary = {"kind": "self_board", "id": board_id} if board_id != "" else {"kind": "none"}
	var payload := {
		"cardId": card_id,
		"target": target,
	}
	_apply_term_index(payload)
	ConnectionManager.send_intent("play_card", payload)


func _begin_showdown() -> void:
	_pending_force_eval = true
	_open_anchor_sheet()


func _stage_board_target(card: Dictionary) -> void:
	var card_id := String(card.get("id", ""))
	var card_type := String(card.get("cardType", ""))
	var candidates: Array = _board_target_candidates(card_type, card_id)
	if candidates.is_empty():
		_toast("No legal active board target.")
		return
	if candidates.size() == 1:
		var only: Dictionary = candidates[0]
		var expr := String(only.get("expression", "that board"))
		_stage(card, "staged play", "Hits %s." % expr, "Play", true, _send_simple_board_play.bind(card_id, only))
		return
	_begin_board_target_flow(card_id, card_type, candidates)
	_stage(card, "staged play", "Click a glowing board.", "Play", false, Callable())


func _stage_board_flow(flow: String, card: Dictionary, note: String) -> void:
	var card_id := String(card.get("id", ""))
	var card_type := String(card.get("cardType", ""))
	var candidates: Array = _composition_outers() if flow == "composition" else _all_board_candidates()
	var needed := 2 if flow == "composition" else 1
	if candidates.size() < needed:
		_toast(_flow_empty_hint(flow))
		return
	_begin_target_flow(flow, card_id, card_type)
	_stage(card, "staged play", note, "Play", false, Callable())


func _open_anchor_sheet() -> void:
	if _staged_card_id != "":
		_close_stage(false)
	var cards: Array = []
	for card in GameModel.local_player().get("hand", []):
		if typeof(card) != TYPE_DICTIONARY:
			continue
		if String(card.get("subtype", "")) != "Anchor":
			continue
		var card_id := String(card.get("id", ""))
		cards.append({
			"id": card_id,
			"glyph": String(CardButtonScript.CARD_SIGILS.get(card_id, "?")),
			"label": String(card.get("name", CardButtonScript.CARD_NAMES.get(card_id, "anchor"))),
		})
	if cards.is_empty():
		_toast("Draw an anchor. Evaluate spends one.")
		_pending_force_eval = false
		return
	var subtitle := "One anchor replaces every variable at once. This is the point you evaluate at."
	var confirm := "Evaluate"
	if _pending_force_eval:
		subtitle = "Showdown needs one anchor. Both players evaluate at this value — pick the one that beats twice theirs."
		confirm = "Showdown"
	if table != null and table.has_method("open_anchors"):
		table.call("open_anchors", cards, subtitle, confirm)


func _on_anchor_chosen(card_id: String) -> void:
	var force := _pending_force_eval
	_pending_force_eval = false
	if table != null and table.has_method("close_anchors"):
		table.call("close_anchors")
	GameModel.selected_variable_value_card_id = card_id
	if force:
		ConnectionManager.send_intent("force_eval", {"variableValueCardId": card_id})
		GameModel.selected_variable_value_card_id = ""
		return
	if not _try_send_eval():
		_toast("Evaluate needs your play, a live board, and this anchor.")


func _on_anchors_closed() -> void:
	_pending_force_eval = false


func _open_eval_cinema(details: Dictionary, value_text: String, verdict: String, win: bool, lines: Array = [], is_local := true, actor_id := "") -> void:
	if table == null or not table.has_method("open_cinema"):
		return
	var seat: Dictionary = GameModel.local_player()
	if not is_local:
		seat = GameModel.player_by_session(actor_id) if actor_id != "" else GameModel.opponent_player()
	var boards: Array = seat.get("boards", [])
	var index := int(details.get("boardIndex", 0))
	var expr := ""
	if index >= 0 and index < boards.size() and boards[index] is Dictionary:
		expr = String((boards[index] as Dictionary).get("expression", ""))
	if expr == "":
		expr = String(details.get("expression", ""))
	if expr == "":
		expr = "(blank)"
	var tag := "your evaluation" if is_local else ("%s's evaluation" % _seat_name(actor_id if actor_id != "" else String(seat.get("sessionId", ""))))
	## The big number is the HP the server reported. The client does not score the board.
	table.call("open_cinema", tag, "Evaluation", "", value_text, verdict, win, lines, expr)


func _eval_lines(details: Dictionary, outcome: String) -> Array:
	var lines: Array = []
	var anchor := _event_card_name(details)
	if anchor != "":
		lines.append("anchor · %s" % anchor)
	if outcome != "":
		lines.append(outcome)
	return lines


func _on_cinema_closed() -> void:
	if String(GameModel.state.get("phase", "")) == "gameOver":
		_render_game_over("gameOver", GameModel.state)


func _clear_motion() -> void:
	_fly_from.clear()
	_fly_deck = ""
	_pending_hit_board = ""
	_play_land_valid = false
	_showdown = {}
	_soft_wipe = false
	_build_word = ""
	_ward_seen_local = false
	_ward_seen_opp = false
	_ward_ready = false


func _remember_draw(details: Dictionary) -> void:
	var deck := String(details.get("deck", ""))
	var ids: Variant = details.get("cardIds", [])
	if deck == "" or not (ids is Array):
		return
	for raw in ids:
		var card_id := String(raw)
		if card_id != "":
			_fly_from[card_id] = deck


func _room_mode() -> String:
	var mode := String(GameModel.state.get("mode", ""))
	if mode == "":
		mode = ConnectionManager.confirmed_mode
	return mode


func _main_board(player: Dictionary) -> Dictionary:
	var boards: Array = player.get("boards", [])
	if boards.is_empty() or not (boards[0] is Dictionary):
		return {}
	return boards[0]


func _expr_or_blank(board: Dictionary) -> String:
	var expr := String(board.get("expression", ""))
	return expr if expr != "" else "(blank)"


func _open_showdown(actor_id: String, stalling: bool) -> void:
	if table == null or not table.has_method("open_duel"):
		return
	var me := GameModel.local_player()
	var them := GameModel.opponent_player()
	var mine := _main_board(me)
	var theirs := _main_board(them)
	_showdown = {
		"actor": actor_id,
		"hp_me": int(me.get("hp10", 0)),
		"hp_them": int(them.get("hp10", 0)),
		"mine_alive": mine.get("isActive", true) != false and not mine.is_empty(),
		"theirs_alive": theirs.get("isActive", true) != false and not theirs.is_empty(),
		"at": Time.get_ticks_msec(),
	}
	var opp_name := String(them.get("displayName", ""))
	if opp_name == "":
		opp_name = "opponent"
	var tag := "stalling showdown" if stalling else "force evaluation"
	var sub := "Five quiet turns. Both main boards evaluate at 1." if stalling else "Both main boards evaluate. Beat twice their value to end the match."
	table.call("open_duel", tag, "Showdown", sub, {
		"who": "your board",
		"expr": _expr_or_blank(mine),
		"value": "…",
		"lines": [],
	}, {
		"who": opp_name,
		"expr": _expr_or_blank(theirs),
		"value": "…",
		"lines": [],
	})
	if String(GameModel.state.get("phase", "")) == "gameOver":
		_settle_showdown()


func _settle_showdown() -> void:
	if _showdown.is_empty():
		return
	if table == null or not table.has_method("cinema_open") or not bool(table.call("cinema_open")):
		_showdown = {}
		return
	var state := GameModel.state
	var phase := String(state.get("phase", ""))
	var me := GameModel.local_player()
	var them := GameModel.opponent_player()
	var mine := _main_board(me)
	var theirs := _main_board(them)
	var hp_me := int(me.get("hp10", 0))
	var hp_them := int(them.get("hp10", 0))
	var mine_alive: bool = mine.get("isActive", true) != false and not mine.is_empty()
	var theirs_alive: bool = theirs.get("isActive", true) != false and not theirs.is_empty()
	var changed: bool = hp_me != int(_showdown.get("hp_me", hp_me)) \
		or hp_them != int(_showdown.get("hp_them", hp_them)) \
		or mine_alive != bool(_showdown.get("mine_alive", mine_alive)) \
		or theirs_alive != bool(_showdown.get("theirs_alive", theirs_alive))
	var age := Time.get_ticks_msec() - int(_showdown.get("at", 0))
	var reason := String(state.get("winReason", ""))
	var winner: Variant = state.get("winner", null)
	var winner_id := String(winner) if winner != null else ""
	var dominated := phase == "gameOver" and reason == "force_eval_domination"
	if not dominated and not changed and age < 700:
		return
	var actor := String(_showdown.get("actor", ""))
	var local_nominated := actor == "" or actor == GameModel.local_session_id
	var updates: Array = []
	var verdict := "resolved"
	var win := false
	var subtitle := ""
	if dominated:
		var local_won := winner_id == GameModel.local_session_id
		if local_won:
			updates = [{"value": "wins", "tone": "win"}, {"value": "falls", "tone": "lose"}]
			verdict = "DOMINATION"
			win = true
			subtitle = "Your board dominates."
		else:
			updates = [{"value": "falls", "tone": "lose"}, {"value": "wins", "tone": "win"}]
			verdict = "DOMINATED"
			win = false
			subtitle = "%s dominates." % _seat_name(winner_id)
	else:
		var nom_dead: bool = (local_nominated and bool(_showdown.get("mine_alive", false)) and not mine_alive) \
			or (not local_nominated and bool(_showdown.get("theirs_alive", false)) and not theirs_alive)
		var d_me := hp_me - int(_showdown.get("hp_me", hp_me))
		var d_them := hp_them - int(_showdown.get("hp_them", hp_them))
		if nom_dead:
			verdict = "NO DOMINATION"
			subtitle = "The nomination fell."
			updates = [
				{"value": _hp_word(d_me), "tone": "lose" if local_nominated else ""},
				{"value": _hp_word(d_them), "tone": "lose" if not local_nominated else ""},
			]
			var fallen: PlayerPanel = local_panel if local_nominated else opponent_panel
			if fallen != null:
				if fallen.has_method("erase_sweep"):
					fallen.erase_sweep(0)
				if fallen.has_method("_hurt_pop"):
					fallen._hurt_pop()
		else:
			updates = [
				{"value": _hp_word(d_me), "tone": ""},
				{"value": _hp_word(d_them), "tone": ""},
			]
		if d_me != 0 and local_panel != null:
			_float_at(local_panel.plate_point(), _hp_word(d_me), "gain" if d_me > 0 else "dmg")
		if d_them != 0 and opponent_panel != null:
			_float_at(opponent_panel.plate_point(), _hp_word(d_them), "gain" if d_them > 0 else "dmg")
	_showdown = {}
	if table.has_method("settle_cinema"):
		table.call("settle_cinema", verdict, win, updates, subtitle)


func _hp_word(delta10: int) -> String:
	if delta10 == 0:
		return "0"
	var shown := float(delta10) / 10.0
	if shown > 0.0:
		return "+%.1f" % shown
	return "−%.1f" % absf(shown)


func _sweep_wiped(panel: PlayerPanel, before: Array) -> void:
	if panel == null:
		return
	var now := {}
	for fact in panel.board_facts():
		if fact is Dictionary:
			now[String(fact.get("id", ""))] = fact
	for fact in before:
		if fact is not Dictionary:
			continue
		var id := String(fact.get("id", ""))
		var expr := String(fact.get("expr", ""))
		if id == "" or expr == "":
			continue
		var cur: Variant = now.get(id, {})
		if cur is not Dictionary:
			continue
		if not bool(cur.get("active", false)):
			continue
		if String(cur.get("expr", "")) != "":
			continue
		var index := int(cur.get("index", 0))
		if panel.has_method("erase_sweep"):
			panel.erase_sweep(index)
		_fx_sparks_at(panel.point_for_index(index))


func _float_rebuilt(panel: PlayerPanel, before: Array, word: String) -> void:
	if panel == null or word == "":
		return
	var was := {}
	for fact in before:
		if fact is Dictionary:
			was[String(fact.get("id", ""))] = fact
	for fact in panel.board_facts():
		if fact is not Dictionary:
			continue
		var id := String(fact.get("id", ""))
		var expr := String(fact.get("expr", ""))
		if not bool(fact.get("active", false)) or expr == "":
			continue
		var prev: Variant = was.get(id, {})
		var fresh := not (prev is Dictionary) or (prev as Dictionary).is_empty()
		if not fresh:
			var old: Dictionary = prev
			fresh = String(old.get("expr", "")) == "" or not bool(old.get("active", false))
		if fresh:
			_float_at(panel.point_for_index(int(fact.get("index", 0))), word, "gain")


func _watch_ward(player: Dictionary, local: bool) -> void:
	var on := bool(player.get("artifactTheoremActive", false)) if not player.is_empty() else false
	var prev := _ward_seen_local if local else _ward_seen_opp
	if local:
		_ward_seen_local = on
	else:
		_ward_seen_opp = on
	if _ward_ready and on and not prev:
		_toast("Ward up — incoming attacks are halved." if local else "Opponent's ward halves your attacks.", false)


func _watch_ward_named(player: Dictionary, sid: String) -> void:
	if sid == "":
		return
	var on := bool(player.get("artifactTheoremActive", false)) if not player.is_empty() else false
	var prev := bool(_ward_seen_by_sid.get(sid, false))
	_ward_seen_by_sid[sid] = on
	if _ward_ready and on and not prev:
		var who := _seat_name(sid)
		if who == "":
			who = "Opponent"
		_toast("%s's ward halves your attacks." % who, false)


func _pop_iso(badge: Label) -> void:
	if badge == null:
		return
	badge.pivot_offset = badge.size * 0.5
	if badge.has_meta("iso_tw"):
		var old: Tween = badge.get_meta("iso_tw")
		if old != null and old.is_valid():
			old.kill()
	badge.scale = Vector2(0.82, 0.82)
	var tw := badge.create_tween()
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(badge, "scale", Vector2(1.06, 1.06), 0.16)
	tw.tween_property(badge, "scale", Vector2.ONE, 0.14)
	badge.set_meta("iso_tw", tw)


func _mark_eval(panel: PlayerPanel, index: int, text: String, erase: bool) -> void:
	if panel == null:
		return
	if panel.has_method("flash_up"):
		panel.flash_up(index)
	if erase and panel.has_method("erase_sweep"):
		panel.erase_sweep(index)
	var at := panel.point_for_index(index) if panel.has_method("point_for_index") else panel.plate_point()
	_float_at(at, text, "dmg" if text == "ERASED" or text == "0" else "gain")
	_fx_sparks_at(at)


func _float_at(at: Vector2, text: String, kind: String) -> void:
	var fx := _table_fx()
	if fx != null and text != "":
		fx.float_num(at, text, kind)


func _locate_board(board_id: String) -> Dictionary:
	if board_id == "":
		return {}
	if local_panel != null and local_panel.has_method("index_for_board"):
		var mine := int(local_panel.call("index_for_board", board_id))
		if mine >= 0:
			return {"panel": local_panel, "index": mine}
	for panel in _opponent_panels():
		if panel is PlayerPanel and (panel as PlayerPanel).has_method("index_for_board"):
			var theirs := int((panel as PlayerPanel).call("index_for_board", board_id))
			if theirs >= 0:
				return {"panel": panel, "index": theirs}
	return {}


func _play_glyph(card_id: String) -> String:
	if "derivative" in card_id:
		return "d/dx"
	if "integrable" in card_id:
		return "∫?"
	if "definite" in card_id:
		return "∫ab"
	if "integral" in card_id:
		return "∫"
	if "limit" in card_id:
		return "lim"
	if "continuity" in card_id:
		return "C⁰"
	if "add-term" in card_id:
		return "+x"
	if "modular" in card_id:
		return "mod"
	if "euler" in card_id and "nt-theorem" in card_id:
		return "a^φ"
	if "nt-theorem" in card_id or "fermat" in card_id:
		return "a^p"
	if "vector" in card_id:
		return "→v"
	if "matrix" in card_id:
		return "[ ]"
	if "transform-rot" in card_id:
		return "rot"
	if "transform-ref" in card_id:
		return "refl"
	if "transform-proj" in card_id:
		return "proj"
	if "transform-scale" in card_id:
		return "×2"
	if "transform" in card_id:
		return "L·U"
	if "eigenvalue" in card_id:
		return "λ"
	if "inverse" in card_id:
		return "A⁻¹"
	if "system" in card_id:
		return "Ax=b"
	if "rank" in card_id or "nullity" in card_id:
		return "rk"
	if "composition" in card_id:
		return "∘"
	if "add-board" in card_id:
		return "⊥"
	return ""


func _play_accent(card_id: String) -> Color:
	if card_id.begins_with("vvc-"):
		return ReadingRoom.EDGE_ANCHOR
	if card_id.begins_with("fcc-"):
		return ReadingRoom.EDGE_FCC
	if card_id.begins_with("num-"):
		return ReadingRoom.EDGE_NUMBER
	if card_id.begins_with("act-"):
		return ReadingRoom.EDGE_ACTION
	return Color(0.78, 0.64, 0.34)


func _play_card_motion(is_local: bool, details: Dictionary) -> void:
	var card_id := String(details.get("cardId", ""))
	var accent := _play_accent(card_id)
	if bool(details.get("pending", false)):
		_pending_hit_board = String(details.get("targetBoardId", ""))
		return
	if card_id.begins_with("act-shield"):
		_toast("Shield up — it absorbs the next hit.", false)
		return
	if card_id.begins_with("act-artifact"):
		_toast("Ward up — incoming attacks are halved.", false)
		return
	if bool(details.get("boardDestroyed", false)):
		var hit_id := String(details.get("targetBoardId", details.get("boardId", "")))
		var hit := _locate_board(hit_id)
		var hit_panel: PlayerPanel = hit.get("panel") as PlayerPanel
		var hit_index := int(hit.get("index", 0))
		if hit_panel == null:
			hit_panel = local_panel if is_local else opponent_panel
			hit_index = 0
		if hit_panel != null:
			if hit_panel.has_method("hit_shake"):
				hit_panel.hit_shake(hit_index)
			_float_at(hit_panel.point_for_index(hit_index), "SINGULAR", "dmg")
		return
	var board_id := String(details.get("boardId", ""))
	if board_id == "":
		board_id = String(details.get("targetBoardId", ""))
	var glyph := _play_glyph(card_id)
	if board_id == "" and glyph == "":
		return
	var found := _locate_board(board_id)
	var panel: PlayerPanel = found.get("panel") as PlayerPanel
	var index := int(found.get("index", 0))
	if panel == null:
		panel = local_panel if is_local else opponent_panel
		index = 0
	if panel == null:
		return
	var land := panel.point_for_index(index) - CardButtonScript.FACE_SIZE * 0.5
	_play_land = land
	_play_land_valid = is_local
	_play_land_accent = accent
	if not is_local:
		var from_panel := _panel_for_session(String(GameModel.state.get("currentTurnPlayerId", "")))
		if from_panel == null:
			from_panel = opponent_panel
		if from_panel != null:
			_slam(from_panel.plate_point() - CardButtonScript.FACE_SIZE * 0.5, land, accent)
	if panel.has_method("flash_up"):
		panel.flash_up(index)
	if glyph != "":
		_float_at(panel.point_for_index(index), glyph, "neutral")
