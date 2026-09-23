## Game — main scene controller (T18/T19/T20 wiring).
##
## Wires the EXISTING UI (game.tscn: two PlayerPanel instances, HandVBox,
## DeckButtons, ActionButtons, PhaseTurnRow, ErrorModal) to the EXISTING
## autoloads/scripts (ConnectionManager, GameModel, PlayerPanel.gd,
## CardButton.gd). This script does not alter PlayerPanel.tscn structure,
## rename any existing node, or introduce an alternate UI layout.
##
## Render rule: every `.text` / `.visible` / `.disabled` value here is
## derived from GameModel.state (itself populated only by
## ConnectionManager on state_changed). No optimistic mutation of
## GameModel happens anywhere in this file.

extends Node2D

@onready var connect_row: HBoxContainer = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ConnectRow
@onready var ip_line_edit: LineEdit = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ConnectRow/IpLineEdit
@onready var connect_button: Button = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ConnectRow/ConnectButton
@onready var status_label: Label = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ConnectRow/StatusLabel

@onready var phase_turn_row: HBoxContainer = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/PhaseTurnRow
@onready var turn_phase_label: Label = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/PhaseTurnRow/TurnPhaseLabel
@onready var turn_owner_label: Label = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/PhaseTurnRow/TurnOwnerLabel

@onready var construction_panel: PanelContainer = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ConstructionPanel
@onready var construction_countdown: Label = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ConstructionPanel/ConstructionInner/ConstructionCountdown
@onready var construction_empty: Label = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ConstructionPanel/ConstructionInner/ConstructionEmpty
@onready var board_list_vbox: VBoxContainer = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ConstructionPanel/ConstructionInner/BoardListVBox

@onready var game_over_overlay: ColorRect = $CanvasLayer/GameOverOverlay
@onready var game_over_result: Label = $CanvasLayer/GameOverOverlay/GameOverCenter/GameOverBox/GameOverVBox/GameOverResult
@onready var game_over_detail: Label = $CanvasLayer/GameOverOverlay/GameOverCenter/GameOverBox/GameOverVBox/GameOverDetail
@onready var game_over_vbox: VBoxContainer = $CanvasLayer/GameOverOverlay/GameOverCenter/GameOverBox/GameOverVBox

@onready var opponent_panel: PlayerPanel = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/OpponentPanel
@onready var local_panel: PlayerPanel = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/LocalPanel

@onready var hand_vbox: HBoxContainer = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/HandVBox

@onready var draw_fcc_button: Button = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/DeckButtons/DrawFCCButton
@onready var draw_number_button: Button = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/DeckButtons/DrawNumberButton
@onready var draw_action_button: Button = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/DeckButtons/DrawActionButton
@onready var deck_count_label: Label = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/DeckButtons/DeckCountLabel
@onready var deck_buttons: HBoxContainer = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/DeckButtons

@onready var end_turn_button: Button = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ActionButtons/EndTurnButton
@onready var evaluate_button: Button = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ActionButtons/EvaluateButton

@onready var error_modal: Panel = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ErrorModal
@onready var error_label: Label = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ErrorModal/ErrorLabel
@onready var error_dismiss_timer: Timer = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer/ErrorModal/ErrorDismissTimer

@onready var main_vbox: VBoxContainer = $CanvasLayer/MarginContainer/ScrollContainer/VBoxContainer

const CardButtonScript = preload("res://scripts/CardButton.gd")

## Friendly display text for each server phase string. Keys are the exact
## lowercase phase strings emitted by the server FSM.
const PHASE_LABELS: Dictionary = {
	"waiting": "Waiting for opponent...",
	"construction": "Construction (build your function)",
	"draw": "Draw Phase",
	"play": "Play Phase",
	"defense": "Defense Phase",
	"resolution": "Resolution",
	"gameOver": "Game Over",
}

## Max expression length accepted by the server (BuildFunctionSchema).
const MAX_EXPRESSION_LEN: int = 500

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

## Base captions for the three draw buttons — the armed deck gets a " ·1"
## suffix so a split-draw selection is visible before the second click.
const DECK_BUTTON_BASE_TEXT: Dictionary = {
	"fcc": "Draw FCC",
	"number": "Draw Number",
	"action": "Draw Action",
}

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

## Phase seen by the previous state_changed. Snapshots stream every 100ms,
## so _armed_deck must reset on phase changes only — not per snapshot.
var _last_phase: String = ""

## Defense banner nodes, built once in _ready (code-built like the
## construction rows — keeps game.tscn untouched).
var _defense_banner: PanelContainer
var _defense_label: Label
var _defense_pass_button: Button

## Room-name field on the connect row, code-built in _ready like the defense
## banner (keeps game.tscn untouched). The bridge routes join_room by it —
## each name is an isolated 2P game, blank falls back to "nerdiclash".
var _room_line_edit: LineEdit

## Room directory UI, code-built in _ready (same convention): a Refresh
## button on the connect row and a list directly under ConnectRow. The
## bridge's list_rooms is pull-only, so Refresh re-asks; a row click fills
## the room field — joining stays the Connect button's job.
var _refresh_rooms_button: Button
var _rooms_vbox: VBoxContainer

## Display-name field + persistent-stats line (wave-20/22). The name rides
## join_room.displayName as the display surface; the durable stats key is
## the per-install identity (user://identity.cfg) that ConnectionManager
## sends on every join + stats pull — a name edit no longer forfeits your
## record. The stats label sits under the room list and is refreshed on
## every lobby pull.
var _name_line_edit: LineEdit
var _stats_label: Label

## Leave button on the connect row, code-built like the room browser.
## Visible only while seated — leave_room unseats us but keeps the socket,
## so leaving returns to this lobby row without a reconnect (wave-12 T2).
var _leave_button: Button

## Mode picker on the connect row and the HUD mode badge on the phase row —
## both code-built in _ready (same convention as the room field; wave-13
## M3). The picker's choice rides join_room.mode; the badge reads the
## snapshot's root `mode`, so it always shows the room's actual mode.
var _mode_option_button: OptionButton
var _mode_badge_label: Label

## Isolation countdown badges — one code-built Label per PlayerPanel's
## CardInner (same overlay convention; PlayerPanel.tscn untouched). The
## snapshot root's variable_isolation_timers is a {sessionId: turnsLeft}
## map, public to both seats; a player appears in it only while their
## countdown runs, and the server deletes the entry when the net breaks
## (wave-13 M5 — the Variable Isolation kill window needs a visible
## countdown on the affected player).
var _isolation_badge_local: Label
var _isolation_badge_opponent: Label

## HP delta floaters — one code-built Label per panel, parented to the
## panel's HPLabel itself so the CardInner VBox layout never shifts when a
## "+1.0"/"-2.0" appears (same overlay convention as the isolation badges;
## PlayerPanel.tscn untouched). _prev_hp10_* tracks the last rendered value
## per panel — null until a populated player first renders, so the first
## snapshot never flashes a delta.
var _hp_delta_local: Label
var _hp_delta_opponent: Label
var _hp_delta_tweens: Dictionary = {}  # Label -> Tween (active fade)
var _prev_hp10_local: Variant = null
var _prev_hp10_opponent: Variant = null

## Draw-step countdown on the DeckButtons row, code-built in _ready (same
## convention as the defense banner — game.tscn untouched). Wave-15: the
## server stamps a 15s turnDeadline on draw and auto-draws for an absent
## player; the label shows only while that deadline is armed (it stays 0 on
## a pre-deadline server, so this is invisible there).
var _draw_countdown_label: Label

## Active phase-flash tween on TurnPhaseLabel (see PHASE_FLASH_* above).
var _phase_flash_tween: Tween = null

## True while a join carrying our held seat credentials is in flight —
## mirrors ConnectionManager._rejoin_attempted (every join while
## GameModel.local_session_id is non-empty carries sessionId +
## reconnectToken, whether a manual Connect or the ~1s auto-retry after a
## drop). Lets the status line say "Reconnecting…"/"Seat reclaimed"
## instead of a bare "Connected".
var _reconnect_pending: bool = false

## Rematch button, code-built into the scene's GameOverVBox in _ready (same
## convention as the defense banner — game.tscn untouched). Rematch votes
## ride the game_event stream, not snapshots, so the opponent's vote is
## tracked as a flag set by ConnectionManager.rematch_offered; both flags
## reset when the phase leaves gameOver (a completed vote resets the room).
var _rematch_button: Button
var _rematch_voted: bool = false
var _opponent_wants_rematch: bool = false
## Edge-gate for the game-over sting (the overlay re-renders every snapshot).
var _game_over_stung: bool = false

## boardIds whose Build button was pressed and is awaiting a server state
## update. Cleared on every state_changed (send_intent is fire-and-forget;
## the next snapshot is the acknowledgement). Kept so a rapid double-render
## before the next snapshot does not re-enable an in-flight button.
var _pending_build_board_ids: Dictionary = {}

## Targeting bar — a mode-agnostic multi-step pick (board(s), then
## variable) code-built just above HandVBox, same convention as the
## defense banner. Two flows share it:
##  * "vi_strike" (variable_isolation mode only): derivative/limit may
##    strike an OPPONENT board (server modes.ts offensiveTargeting
##    overlay) — one board pick over every active board on the table,
##    then `variable` picks the surviving variable.
##  * "composition" (any mode): two board picks over OUR OWN active
##    boards — outer first, then inner — then the outer board's variable.
var _target_bar: PanelContainer
var _target_label: Label
var _target_options: HBoxContainer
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
	_build_defense_banner()
	_build_room_field()
	_build_stats_row()
	_build_room_browser()
	_build_leave_button()
	_build_mode_picker()
	## Runs after the index-pinning builders (Refresh@3, Leave@4, Mode@2) —
	## inserting the name field at index 1 shifts them all one right, which
	## is exactly where it belongs (ip, name, room, mode, connect, …).
	_build_name_field()
	_build_mode_badge()
	_build_isolation_badges()
	_build_hp_delta_labels()
	_build_rematch_button()
	_build_draw_countdown()
	_build_target_bar()
	_render_from_model()


## Room LineEdit between IpLineEdit and ConnectButton — a second named input
## on the same row, matching the row's spacing conventions.
func _build_room_field() -> void:
	_room_line_edit = LineEdit.new()
	_room_line_edit.text = ConnectionManager.room_name
	_room_line_edit.placeholder_text = "room"
	_room_line_edit.max_length = 32
	_room_line_edit.custom_minimum_size = Vector2(120, 0)
	connect_row.add_child(_room_line_edit)
	connect_row.move_child(_room_line_edit, 1)


## Display-name field (wave-20) — index 1, between IpLineEdit and the room
## field. Blank is fine (server falls back to sessionId); the name is the
## display surface — stats follow the stored identity, not this field.
func _build_name_field() -> void:
	_name_line_edit = LineEdit.new()
	_name_line_edit.placeholder_text = "name"
	_name_line_edit.max_length = 24
	_name_line_edit.custom_minimum_size = Vector2(110, 0)
	connect_row.add_child(_name_line_edit)
	connect_row.move_child(_name_line_edit, 1)


## Persistent-stats line under the room list (wave-20). Built before
## _build_room_browser so the rooms VBox lands at index connect_row+1 and
## this label sits directly beneath it. Refreshed by _on_room_listed.
func _build_stats_row() -> void:
	_stats_label = Label.new()
	_stats_label.add_theme_color_override("font_color", TEXT_DIM)
	_stats_label.text = ""
	main_vbox.add_child(_stats_label)
	main_vbox.move_child(_stats_label, connect_row.get_index() + 1)


## Refresh goes on the connect row (between ConnectButton and StatusLabel);
## the rows themselves stack in a VBox directly under ConnectRow.
func _build_room_browser() -> void:
	_refresh_rooms_button = Button.new()
	_refresh_rooms_button.text = "Refresh"
	_refresh_rooms_button.tooltip_text = "List rooms on this server"
	_refresh_rooms_button.pressed.connect(_on_refresh_rooms_pressed)
	connect_row.add_child(_refresh_rooms_button)
	connect_row.move_child(_refresh_rooms_button, 3)
	_rooms_vbox = VBoxContainer.new()
	main_vbox.add_child(_rooms_vbox)
	main_vbox.move_child(_rooms_vbox, connect_row.get_index() + 1)


## Leave sits between Refresh and StatusLabel — hidden until a seat exists
## (see _on_connected/_on_room_left/_on_connection_error).
func _build_leave_button() -> void:
	_leave_button = Button.new()
	_leave_button.text = "Leave"
	_leave_button.tooltip_text = "Leave the room — the connection stays open"
	_leave_button.visible = false
	_leave_button.pressed.connect(_on_leave_pressed)
	connect_row.add_child(_leave_button)
	connect_row.move_child(_leave_button, 4)


## Mode OptionButton between the room field and ConnectButton (index 2).
## Must run after _build_room_browser/_build_leave_button — those move to
## fixed indices 3/4, which only land right while ConnectButton still
## sits at index 2.
func _build_mode_picker() -> void:
	_mode_option_button = OptionButton.new()
	for option in MODE_OPTIONS:
		_mode_option_button.add_item(String(option["label"]))
		_mode_option_button.set_item_metadata(_mode_option_button.item_count - 1, option["value"])
	_mode_option_button.selected = 0
	_mode_option_button.tooltip_text = "Game mode — fixed for the room once created"
	connect_row.add_child(_mode_option_button)
	connect_row.move_child(_mode_option_button, 2)


## Small mode readout appended to the phase row (next to the turn labels).
## Fed by the snapshot's root `mode` — getStateSnapshot surfaces
## config.mode flat — so a rejoined room shows its own mode, not the
## picker's request.
func _build_mode_badge() -> void:
	_mode_badge_label = Label.new()
	_mode_badge_label.add_theme_color_override("font_color", TEXT_DIM)
	_mode_badge_label.add_theme_font_size_override("font_size", 16)
	_mode_badge_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_mode_badge_label.visible = false
	phase_turn_row.add_child(_mode_badge_label)


## Wire GameMode → display label; unknown values pass through verbatim.
func _mode_label(mode: String) -> String:
	return String(MODE_LABELS.get(mode, mode))


## Draw-deadline countdown appended to the DeckButtons row. _process ticks
## the text while draw is armed; render/phase changes only gate visibility.
func _build_draw_countdown() -> void:
	_draw_countdown_label = Label.new()
	_draw_countdown_label.add_theme_color_override("font_color", TEXT_DIM)
	_draw_countdown_label.add_theme_font_size_override("font_size", 14)
	_draw_countdown_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_draw_countdown_label.visible = false
	deck_buttons.add_child(_draw_countdown_label)


## The server resolved an absent player's draw on the 15s deadline (wave-15
## auto_draw game_event). Transient hint only — snapshots carry the hand.
func _on_auto_drawn(actor_id: String) -> void:
	if actor_id == GameModel.local_session_id:
		_show_error("", "Draw timed out — the server drew for you")
	else:
		_show_error("", "Opponent's draw timed out — auto-drawn")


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
	var actor: String = "You" if is_local else "Opponent"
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
		"play_card":
			Sfx.play("card_play")
			line = "%s played %s" % [actor, card_name if card_name != "" else "a card"]
		"attack_resolved":
			Sfx.play("attack")
			var damage: float = float(details.get("damage10", 0)) / 10.0
			line = "Attack resolved: −%.1f HP" % damage
			if bool(details.get("artifactHalved", false)):
				line += " · halved by ward"
		"eval_function":
			if bool(details.get("boardDestroyed", false)):
				Sfx.play("eval_bad")
				line = "%s evaluated — board destroyed" % actor
			elif details.has("hpGain10"):
				Sfx.play("eval")
				line = "%s evaluated a board (+%.1f HP)" % [actor, float(details.get("hpGain10", 0)) / 10.0]
			else:
				Sfx.play("eval")
				line = "%s evaluated a board" % actor
		"force_eval":
			Sfx.play("showdown")
			if String(details.get("trigger", "")) == "stalling":
				var counter: String = String(details.get("counter", ""))
				line = "Stalling force-eval" + (" — %s limit reached" % counter if counter != "" else "")
			else:
				line = "%s forced a showdown" % actor
		"trap_triggered":
			Sfx.play("trap_fire")
			var countered: String = String(details.get("countered", "")).replace("_", " ")
			line = "%s trap countered %s" % [
				"Your" if is_local else "Opponent's",
				countered if countered != "" else "the play",
			]
		"trap_set":
			Sfx.play("trap")
			## No card identity in details — trap contents stay private.
			line = "%s set a trap" % actor
		"play_defense":
			Sfx.play("shield")
			line = "%s defended" % actor
			if card_name != "":
				line += " with %s" % card_name
		"build_function":
			Sfx.play("build")
			line = "%s built a function" % actor
		"draw_cards":
			Sfx.play("draw")
			var raw_ids: Variant = details.get("cardIds", [])
			var drawn_count: int = raw_ids.size() if raw_ids is Array else 0
			line = "%s drew %d card%s" % [actor, drawn_count, "" if drawn_count == 1 else "s"] if drawn_count > 0 else "%s drew cards" % actor
			var deck_name: String = String(details.get("deck", ""))
			if deck_name != "":
				line += " (%s)" % deck_name
		"end_turn":
			## Your own turn end is obvious from the phase flip — only the
			## opponent's is worth a feed line.
			if not is_local:
				line = "Opponent ended their turn"
	if line != "":
		_show_error("", line)


## One "isolated: N turns left" readout per player, parked inside the
## panel's CardInner right after TrapSlotIndicator (index 4 — above the
## function-board slots). Hidden until a timer entry exists for that seat.
func _build_isolation_badges() -> void:
	_isolation_badge_local = _make_isolation_badge(local_panel)
	_isolation_badge_opponent = _make_isolation_badge(opponent_panel)


func _make_isolation_badge(panel: PlayerPanel) -> Label:
	var badge := Label.new()
	badge.add_theme_font_size_override("font_size", 13)
	badge.add_theme_color_override("font_color", PHASE_COLORS["defense"])
	badge.visible = false
	var inner: VBoxContainer = panel.get_node("Card/CardInner")
	inner.add_child(badge)
	inner.move_child(badge, 4)
	return badge


## One "+1.0"/"-2.0" floater per panel, parented to its HPLabel — a Label
## child positioned beside the HP text (see _show_hp_delta) instead of a
## CardInner row, so the VBox layout never shifts when it appears.
func _build_hp_delta_labels() -> void:
	_hp_delta_local = _make_hp_delta_label(local_panel)
	_hp_delta_opponent = _make_hp_delta_label(opponent_panel)


func _make_hp_delta_label(panel: PlayerPanel) -> Label:
	var hp_label: Label = panel.get_node("Card/CardInner/HPLabel")
	var badge := Label.new()
	badge.add_theme_font_size_override("font_size", 14)
	badge.mouse_filter = Control.MOUSE_FILTER_IGNORE
	badge.visible = false
	hp_label.add_child(badge)
	return badge


## The picker's wire value — the selected item's metadata, defaulting to
## the first entry (nerdiclash).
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
		row.text = "%s — %d/2 — %s — %s" % [
			listed_name,
			int(info.get("playerCount", 0)),
			String(info.get("phase", "waiting")),
			_mode_label(listed_mode) if listed_mode != "" else "?",
		]
		## A live room's mode is fixed — preset the picker to the row's mode
		## so the following Connect agrees with it (MODE_MISMATCH otherwise).
		row.pressed.connect(func() -> void:
			_room_line_edit.text = listed_name
			_select_mode(listed_mode)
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
	status_label.text = "Reconnecting…" if _reconnect_pending else "Connecting..."
	ConnectionManager.connect_to_server(ip_line_edit.text, _name_line_edit.text, _room_line_edit.text, _selected_mode())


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
	status_label.text = "Left room — still connected"
	_render_from_model()
	## Still on the same socket — refresh the lobby directory in place.
	ConnectionManager.send_list_rooms()


func _on_connected(role: String) -> void:
	_local_role = role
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
	status_label.text = base if mode_text == "" else "%s — %s" % [base, mode_text]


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
		status_label.text = "Connection failed"
	elif code == "ERR_DISCONNECTED":
		## With a held sessionId the ~1s auto-retry is a seat-reclaim join —
		## only the "retrying" message actually schedules it; a second
		## consecutive drop says "press Connect" and waits for the user.
		if GameModel.local_session_id != "" and message.contains("retrying"):
			_reconnect_pending = true
			status_label.text = "Reconnecting…"
		else:
			status_label.text = "Disconnected"
	elif code == "ROOM_FULL" or code == "SEAT_GONE":
		## The reclaim attempt failed — a following "connected" (SEAT_GONE
		## falls through to a fresh seat) is not a reclaim.
		_reconnect_pending = false
		status_label.text = "Disconnected"
	elif code == "GAME_OVER":
		status_label.text = "Game over"
	elif code == "INVALID_PAYLOAD" or code == "MODE_MISMATCH" or code == "ALREADY_JOINED":
		## The bridge keeps the socket open on join rejections — without a
		## status update the label stays stuck on "Connecting..." forever.
		if not ConnectionManager.is_connected_to_room():
			status_label.text = "Join rejected"
	## A drop/ROOM_FULL leaves us unseated — Leave only exists while the
	## bridge still holds a seat for this socket.
	_leave_button.visible = ConnectionManager.is_connected_to_room()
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
	var state: Dictionary = GameModel.state
	var phase: String = String(state.get("phase", "waiting"))
	turn_phase_label.text = "Phase: %s" % PHASE_LABELS.get(phase, phase)
	turn_phase_label.add_theme_color_override("font_color", PHASE_COLORS.get(phase, PHASE_DEFAULT_COLOR))
	var turn_owner: String = String(state.get("currentTurnPlayerId", ""))
	var is_mine: bool = turn_owner != "" and turn_owner == GameModel.local_session_id
	turn_owner_label.text = "Turn: %s%s" % [turn_owner, " (you)" if is_mine else ""]

	var local_player: Dictionary = GameModel.local_player()
	var opponent_player: Dictionary = GameModel.opponent_player()
	local_panel.update_from_player(local_player, "You", "Your HP: ")
	opponent_panel.update_from_player(opponent_player, "Opponent", "Opponent HP: ")
	_prev_hp10_local = _render_hp_delta(_hp_delta_local, local_player, _prev_hp10_local)
	_prev_hp10_opponent = _render_hp_delta(_hp_delta_opponent, opponent_player, _prev_hp10_opponent)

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


## First active board holding a 2-D matrix — Transform Lens / Eigen Lance
## only affect matrix boards (anything else fizzles server-side; see
## server/src/math/linalg.ts for the detection rule this mirrors).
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

func _render_construction_panel(phase: String, local_player: Dictionary) -> void:
	var is_construction: bool = phase == "construction"
	construction_panel.visible = is_construction

	# Clear everything when leaving construction phase
	if not is_construction:
		for child in board_list_vbox.get_children():
			child.queue_free()
		_board_row_cache.clear()
		return

	# Clear cache and free rows for boards that disappeared
	var current_board_ids = []
	for board in local_player.get("boards", []):
		current_board_ids.append(String(board.get("boardId", "")))
	
	for board_id in _board_row_cache.keys():
		if not current_board_ids.has(board_id):
			var row = _board_row_cache[board_id]
			if is_instance_valid(row):
				row.queue_free()
			_board_row_cache.erase(board_id)

	var boards: Array = local_player.get("boards", [])
	construction_empty.visible = boards.is_empty()

	# Reconcile: reuse existing rows, create new ones only for new board IDs
	for board in boards:
		var board_id: String = String(board.get("boardId", ""))
		var expression: String = String(board.get("expression", ""))
		
		if _board_row_cache.has(board_id):
			# Reuse existing row - just update the expression label
			var row = _board_row_cache[board_id]
			if is_instance_valid(row):
				var expr_label = row.get_child(1) as Label  # expr_label is at index 1
				if expr_label:
					expr_label.text = expression if expression != "" else "— none —"
			else:
				# Row exists in cache but is invalid, recreate it
				row.queue_free()
				_board_row_cache.erase(board_id)
				var new_row = _make_board_row(board_id, expression)
				board_list_vbox.add_child(new_row)
				_board_row_cache[board_id] = new_row
		else:
			# New board ID, create a new row
			var new_row = _make_board_row(board_id, expression)
			board_list_vbox.add_child(new_row)
			_board_row_cache[board_id] = new_row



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
	entry.placeholder_text = "e.g. x^2 + 1"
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
	var expr: String = entry.text.strip_edges()
	if expr == "" or expr.length() > MAX_EXPRESSION_LEN:
		return

	## Disable immediately; re-enabled by the next state_changed (send_intent
	## is fire-and-forget with no per-intent callback).
	build_button.disabled = true
	_pending_build_board_ids[board_id] = true
	ConnectionManager.send_intent("build_function", {
		"boardId": board_id,
		"expression": expr,
	})


## Builds the defense banner once — a PanelContainer with a status label
## and a Pass button — parked right under the phase row. Only visible while
## phase == "defense" (see _render_defense_banner).
func _build_defense_banner() -> void:
	_defense_banner = PanelContainer.new()
	_defense_banner.name = "DefenseBanner"
	_defense_banner.visible = false
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.137, 0.137, 0.227)
	sb.set_corner_radius_all(8)
	sb.set_border_width_all(1)
	sb.border_width_left = 4
	sb.border_color = PHASE_COLORS["defense"]
	sb.set_content_margin_all(10)
	_defense_banner.add_theme_stylebox_override("panel", sb)

	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 12)
	_defense_banner.add_child(row)

	_defense_label = Label.new()
	_defense_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_defense_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_defense_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_defense_label.add_theme_font_size_override("font_size", 16)
	_defense_label.add_theme_color_override("font_color", PHASE_COLORS["defense"])
	row.add_child(_defense_label)

	_defense_pass_button = Button.new()
	_style_button_primary(_defense_pass_button)
	_defense_pass_button.pressed.connect(_on_defense_pass_pressed)
	row.add_child(_defense_pass_button)

	main_vbox.add_child(_defense_banner)
	main_vbox.move_child(_defense_banner, 2)


func _render_defense_banner(phase: String, state: Dictionary) -> void:
	_defense_banner.visible = phase == "defense"
	if phase != "defense":
		return

	var is_target: bool = _is_defense_target(state)
	_defense_label.text = _defense_banner_text()
	_defense_pass_button.visible = is_target
	var damage: float = float(state.get("pendingAttackDamage10", 0)) / 10.0
	_defense_pass_button.text = "Pass (take %s damage)" % str(damage)
	_defense_pass_button.disabled = bool(state.get("defenseResponseUsed", false))


func _defense_banner_text() -> String:
	var remaining: int = _deadline_seconds_left()
	if _is_defense_target(GameModel.state):
		return "INCOMING ATTACK — play a Shield/Trap or Pass (%ds)" % remaining
	return "Opponent is defending… (%ds)" % remaining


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
func _build_target_bar() -> void:
	_target_bar = PanelContainer.new()
	_target_bar.name = "TargetBar"
	_target_bar.visible = false
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.137, 0.137, 0.227)
	sb.set_corner_radius_all(8)
	sb.set_border_width_all(1)
	sb.border_width_left = 4
	sb.border_color = PHASE_COLORS["play"]
	sb.set_content_margin_all(10)
	_target_bar.add_theme_stylebox_override("panel", sb)

	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 12)
	_target_bar.add_child(row)

	_target_label = Label.new()
	_target_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_target_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_target_label.add_theme_font_size_override("font_size", 15)
	_target_label.add_theme_color_override("font_color", PHASE_COLORS["play"])
	row.add_child(_target_label)

	_target_options = HBoxContainer.new()
	_target_options.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_target_options.add_theme_constant_override("separation", 8)
	row.add_child(_target_options)

	var cancel_button := Button.new()
	cancel_button.text = "Cancel"
	cancel_button.pressed.connect(_cancel_target_flow)
	row.add_child(cancel_button)

	main_vbox.add_child(_target_bar)
	main_vbox.move_child(_target_bar, hand_vbox.get_index())


## Opens the bar on its first board step for the given flow. Guards the
## candidate count up front: a VI strike needs any one active board on
## the table; composition needs two of OUR OWN active boards (the outer
## pick can't double as the inner).
func _begin_target_flow(flow: String, card_id: String, card_type: String) -> void:
	var candidates: Array = _own_board_candidates() if flow == "composition" else _all_board_candidates()
	var needed: int = 2 if flow == "composition" else 1
	if candidates.size() < needed:
		_show_error("", _flow_empty_hint(flow))
		return
	_target_flow = flow
	_target_card_id = card_id
	_target_card_type = card_type
	_target_outer = {}
	_target_inner = {}
	_target_pick_sig = ""
	_target_bar.visible = true
	_show_board_pick(candidates)


func _cancel_target_flow() -> void:
	_target_flow = ""
	_target_card_id = ""
	_target_card_type = ""
	_target_outer = {}
	_target_inner = {}
	_target_pick_sig = ""
	if _target_bar != null:
		_target_bar.visible = false


## The banner hint when a flow's board step finds no candidates — either
## up front (the click guard in _begin_target_flow) or mid-pick when a
## snapshot shrinks the set (_show_board_pick's empty branch).
func _flow_empty_hint(flow: String) -> String:
	return "Needs two active boards to compose" if flow == "composition" else "No active boards to strike"


## Every active board on the table as a pick candidate {kind, id, owner,
## expression} — own boards target self_board, the opponent's opp_board
## (public in snapshots). Both kinds are legal strike targets in VI;
## own-board strikes are just usually bad strategy.
func _all_board_candidates() -> Array:
	var candidates: Array = _own_board_candidates()
	for board in GameModel.opponent_player().get("boards", []):
		if bool(board.get("isActive", false)):
			candidates.append({
				"kind": "opp_board",
				"id": String(board.get("boardId", "")),
				"owner": "Opponent",
				"expression": String(board.get("expression", "")),
			})
	return candidates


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
		})
	return candidates


## A signature of the candidate set — a changed board list or expression
## rebuilds the option buttons; an unchanged one leaves them alone.
func _candidates_sig(candidates: Array) -> String:
	var parts: Array = []
	for candidate in candidates:
		parts.append("%s|%s|%s" % [
			String(candidate["kind"]),
			String(candidate["id"]),
			String(candidate["expression"]),
		])
	return ";".join(parts)


## The prompt for whichever board step the flow is on.
func _board_pick_prompt() -> String:
	if _target_flow == "composition":
		return "Composition — pick the %s board:" % ("outer" if _target_outer.is_empty() else "inner")
	return "%s — pick a board:" % _target_card_type.capitalize()


func _show_board_pick(candidates: Array) -> void:
	if candidates.is_empty():
		var flow: String = _target_flow
		_cancel_target_flow()
		_show_error("", _flow_empty_hint(flow))
		return
	_target_pick_sig = _candidates_sig(candidates)
	_target_label.text = _board_pick_prompt()
	for child in _target_options.get_children():
		_target_options.remove_child(child)
		child.queue_free()
	for candidate in candidates:
		var expr: String = String(candidate["expression"])
		var button := Button.new()
		button.text = "%s: %s (%s)" % [
			String(candidate["owner"]),
			expr if expr != "" else "— empty —",
			String(candidate["id"]).substr(0, 8),
		]
		button.tooltip_text = String(candidate["id"])
		if String(candidate["kind"]) == "opp_board":
			button.add_theme_color_override("font_color", PHASE_COLORS["defense"])
		button.pressed.connect(_on_board_picked.bind(candidate))
		_target_options.add_child(button)


## Board-step advance: a VI strike's single pick IS the target and goes
## straight to the variable step; composition takes two picks — outer,
## then inner — before the variable step (over the OUTER board's vars).
func _on_board_picked(candidate: Dictionary) -> void:
	if _target_flow == "composition":
		if _target_outer.is_empty():
			_target_outer = candidate
			_show_board_pick(_own_board_candidates(String(candidate["id"])))
			return
		_target_inner = candidate
		_offer_variable_pick(_target_outer)
		return
	_target_outer = candidate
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
	if _target_flow == "composition":
		_target_label.text = "Variable to substitute (%s: %s):" % [
			String(candidate["owner"]),
			String(candidate["expression"]),
		]
	else:
		var verb := "keep" if _target_card_type == "derivative" else "strip"
		_target_label.text = "Variable to %s (%s: %s):" % [
			verb,
			String(candidate["owner"]),
			String(candidate["expression"]),
		]
	for child in _target_options.get_children():
		_target_options.remove_child(child)
		child.queue_free()
	for variable in variables:
		var button := Button.new()
		button.text = String(variable)
		button.pressed.connect(_send_targeted_play.bind(String(variable)))
		_target_options.add_child(button)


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
	ConnectionManager.send_intent("play_card", payload)
	_cancel_target_flow()


## The candidate list for the board step the flow is currently on — null
## once the picks have moved to the variable step (those buttons stay
## static; the picked board's expression was frozen by the pick).
func _pending_board_candidates() -> Variant:
	match _target_flow:
		"composition":
			if _target_outer.is_empty():
				return _own_board_candidates()
			if _target_inner.is_empty():
				return _own_board_candidates(String(_target_outer["id"]))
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
func _build_rematch_button() -> void:
	_rematch_button = Button.new()
	_rematch_button.text = "Rematch"
	_rematch_button.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_style_button_primary(_rematch_button)
	_rematch_button.pressed.connect(_on_rematch_pressed)
	game_over_vbox.add_child(_rematch_button)


## Fire-and-forget like Build: the server acks the vote and broadcasts a
## 'rematch' game_event; a second vote from the opponent flips the room to
## a fresh construction game on the same seats.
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
func _on_rematch_offered(_actor_id: String) -> void:
	_opponent_wants_rematch = true
	_show_error("", "Opponent wants a rematch")
	_render_from_model()


## Full-screen modal shown only in the gameOver phase. Compares the winning
## sessionId against this client's own to pick the outcome text.
func _render_game_over(phase: String, state: Dictionary) -> void:
	var is_over: bool = phase == "gameOver"
	game_over_overlay.visible = is_over
	if not is_over:
		_rematch_voted = false
		_opponent_wants_rematch = false
		_game_over_stung = false
		return

	var winner: Variant = state.get("winner", null)
	var winner_id: String = String(winner) if winner != null else ""
	if winner_id == "":
		game_over_result.text = "Draw"
		game_over_detail.text = "No winner this match."
	elif winner_id == GameModel.local_session_id:
		game_over_result.text = "You Win!"
		game_over_detail.text = "You defeated your opponent."
	else:
		game_over_result.text = "You Lose"
		game_over_detail.text = "Your opponent won this match."

	# The sting fires on the edge only — this renderer runs every snapshot.
	if not _game_over_stung:
		_game_over_stung = true
		Sfx.play("win" if winner_id == GameModel.local_session_id else "lose" if winner_id != "" else "draw_game")

	var reason: String = String(WIN_REASON_LABELS.get(String(state.get("winReason", "")), ""))
	if reason != "":
		game_over_detail.text += "\n%s" % reason
	if _opponent_wants_rematch:
		game_over_detail.text += "\nOpponent wants a rematch."
	_rematch_button.disabled = _rematch_voted
	_rematch_button.text = "Waiting for opponent…" if _rematch_voted else "Rematch"


## Updates the construction countdown, the defense banner, and the draw
## countdown every frame while those phases are active. turnDeadline is a
## server Unix-ms timestamp; remaining seconds are derived against the local
## clock and floored at zero. Draw only shows while a deadline is armed
## (turnDeadline > 0) — a pre-wave-15 server leaves it 0 and the label hides.
func _process(_delta: float) -> void:
	var phase: String = String(GameModel.state.get("phase", ""))
	if phase == "construction":
		construction_countdown.text = "%ds" % _deadline_seconds_left()
	elif phase == "defense" and _defense_label != null:
		_defense_label.text = _defense_banner_text()
	var draw_armed: bool = phase == "draw" and float(GameModel.state.get("turnDeadline", 0)) > 0.0
	_draw_countdown_label.visible = draw_armed
	if draw_armed:
		_draw_countdown_label.text = "auto-draw in %ds" % _deadline_seconds_left()


## Snapshot-root `mode` → "Mode: X" badge on the phase row; hidden before
## the first snapshot (no mode known yet) and after a leave/reset.
func _render_mode_badge(state: Dictionary) -> void:
	var mode: String = String(state.get("mode", ""))
	_mode_badge_label.visible = mode != ""
	if mode != "":
		_mode_badge_label.text = "Mode: %s" % _mode_label(mode)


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


func _render_isolation_badge(badge: Label, timers: Dictionary, player: Dictionary) -> void:
	var session_id: String = String(player.get("sessionId", ""))
	var turns_left: Variant = timers.get(session_id) if session_id != "" else null
	badge.visible = turns_left != null
	if turns_left != null:
		badge.text = "isolated: %d turns left" % int(turns_left)


## Returns the panel's new hp10 baseline, flashing a fading "+1.0"/"-2.0"
## beside the HP text when the snapshot moved it off the previously
## rendered value. prev == null — first render, or an empty player dict
## reset it (leave/seat teardown) — records the baseline without flashing.
func _render_hp_delta(badge: Label, player: Dictionary, prev_hp10: Variant) -> Variant:
	if player.is_empty():
		return null
	var hp10: int = int(player.get("hp10", 0))
	if prev_hp10 != null and hp10 != int(prev_hp10):
		_show_hp_delta(badge, hp10 - int(prev_hp10))
	return hp10


## Gains in math green, damage in low-HP red; hold briefly, then fade out.
## A retrigger mid-fade kills the old tween and restarts opaque.
func _show_hp_delta(badge: Label, delta10: int) -> void:
	var delta: float = delta10 / 10.0
	badge.text = "+%.1f" % delta if delta > 0.0 else "%.1f" % delta
	badge.add_theme_color_override("font_color", MATH_GREEN if delta > 0.0 else HP_LOSS_RED)
	## Parked just right of the HP text — the badge is an HPLabel child, so
	## position is relative to it; measure the rendered string (the label's
	## VBox slot is full-width, far wider than the text itself).
	var hp_label := badge.get_parent() as Label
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


func _rebuild_hand(local_player: Dictionary) -> void:
	for child in hand_vbox.get_children():
		# Remove immediately before queueing deletion so a same-frame rebuild can
		# reuse the stable node names below without Godot appending @Button@NNN.
		hand_vbox.remove_child(child)
		child.queue_free()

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

	for card in hand:
		var card_id: String = String(card.get("id", ""))
		var button := CardButtonScript.new()
		button.name = "HandCard_%s" % card_id
		hand_vbox.add_child(button)
		button.set_card(card)
		if defending:
			var card_type: String = String(card.get("cardType", ""))
			button.disabled = not (card_type == "shield" or card_type == "trap")
		else:
			button.disabled = not can_play
		button.set_selected(
			card_id == GameModel.selected_variable_value_card_id
			or card_id == GameModel.selected_factor_card_id
			or card_id == _target_card_id
			or card_id == String(local_player.get("trapCardId", ""))
		)
		button.card_clicked.connect(_on_card_clicked)


## Routes a hand-card click to the right intent by cardType/subtype — the
## client does no rule validation, it only picks the intent shape the server
## contract expects (server/src/shared/messages.ts).
func _on_card_clicked(card_id: String) -> void:
	## Any card click dismisses a pending targeting-bar pick — clicking a
	## different card both cancels it and dispatches normally below;
	## clicking the same card simply restarts the pick.
	if _target_card_id != "":
		_cancel_target_flow()
	var local_player: Dictionary = GameModel.local_player()
	var hand: Array = local_player.get("hand", [])
	var clicked_card: Dictionary = {}
	for card in hand:
		if String(card.get("id", "")) == card_id:
			clicked_card = card
			break
	if clicked_card.is_empty():
		return

	var state: Dictionary = GameModel.state
	var card_type: String = String(clicked_card.get("cardType", ""))
	var subtype: String = String(clicked_card.get("subtype", ""))

	## Defense window: only the attack target may answer, and only with a
	## reactive card (shield/trap per PlayDefenseCommand).
	if String(state.get("phase", "")) == "defense" and _is_defense_target(state):
		if card_type == "shield" or card_type == "trap":
			ConnectionManager.send_intent("play_defense", {
				"cardId": card_id,
				"targetTriggerId": String(state.get("pendingTriggerId", "")),
			})
		return

	## Variable Value Cards ("Anchor" subtype, see
	## server/src/data/card-catalog.json vvc-1..5) are selected rather than
	## played directly — they are consumed by eval_function/force_eval.
	if subtype == "Anchor":
		if GameModel.selected_variable_value_card_id == card_id:
			GameModel.selected_variable_value_card_id = ""
		else:
			GameModel.selected_variable_value_card_id = card_id
		_render_from_model()
		return

	if card_type == "forceEval":
		if GameModel.selected_variable_value_card_id == "":
			_show_error("", "Select an Anchor (value) card first")
			return
		ConnectionManager.send_intent("force_eval", {
			"variableValueCardId": GameModel.selected_variable_value_card_id,
		})
		GameModel.selected_variable_value_card_id = ""
		return

	if card_type == "offensive" or card_type == "martialTheorem":
		var opponent_id: String = String(GameModel.opponent_player().get("sessionId", ""))
		if opponent_id == "":
			_show_error("", "No opponent to target")
			return
		var payload: Dictionary = {
			"cardId": card_id,
			"target": {"kind": "opp", "id": opponent_id},
		}
		var factor_id: String = GameModel.selected_factor_card_id
		if factor_id != "" and _hand_has_card(hand, factor_id):
			payload["numberFactorCardIds"] = [factor_id]
		ConnectionManager.send_intent("play_card", payload)
		GameModel.selected_factor_card_id = ""
		return

	## Mod Cage rewrites an own board's expression — target the first active
	## own board (same shape the generic board-scoped fallthrough sends).
	if card_type == "modular":
		var mod_board_id: String = _first_active_board_id(local_player)
		var mod_target: Dictionary = {"kind": "self_board", "id": mod_board_id} if mod_board_id != "" else {"kind": "none"}
		ConnectionManager.send_intent("play_card", {
			"cardId": card_id,
			"target": mod_target,
		})
		return

	## Fermat Echo attacks the opponent's function — target their first
	## active board (opponent boards are public in snapshots).
	if card_type == "ntTheorem":
		var opp_board_id: String = _first_active_board_id(GameModel.opponent_player())
		var nt_target: Dictionary = {"kind": "opp_board", "id": opp_board_id} if opp_board_id != "" else {"kind": "none"}
		ConnectionManager.send_intent("play_card", {
			"cardId": card_id,
			"target": nt_target,
		})
		return

	## Vector Shift / Matrix Weave create a new board on the caster — the
	## server mints the board id, so no target is needed ('none').
	if card_type == "vector" or card_type == "matrix":
		ConnectionManager.send_intent("play_card", {
			"cardId": card_id,
			"target": {"kind": "none"},
		})
		return

	## Transform Lens rewrites an own matrix board to its LUP U factor —
	## prefer the first active own matrix board, else first active board.
	if card_type == "transform":
		var lens_board_id: String = _first_active_matrix_board_id(local_player)
		if lens_board_id == "":
			lens_board_id = _first_active_board_id(local_player)
		var lens_target: Dictionary = {"kind": "self_board", "id": lens_board_id} if lens_board_id != "" else {"kind": "none"}
		ConnectionManager.send_intent("play_card", {
			"cardId": card_id,
			"target": lens_target,
		})
		return

	## Eigen Lance kills a singular opponent matrix board — prefer their
	## first active matrix board, else their first active board.
	if card_type == "eigenvalue":
		var lance_board_id: String = _first_active_matrix_board_id(GameModel.opponent_player())
		if lance_board_id == "":
			lance_board_id = _first_active_board_id(GameModel.opponent_player())
		var lance_target: Dictionary = {"kind": "opp_board", "id": lance_board_id} if lance_board_id != "" else {"kind": "none"}
		ConnectionManager.send_intent("play_card", {
			"cardId": card_id,
			"target": lance_target,
		})
		return

	if card_type == "trap":
		if String(local_player.get("trapCardId", "")) != "":
			_show_error("", "Trap slot already occupied")
			return
		## `trigger` is optional and ignored server-side — the server derives
		## trap behavior from the card's catalog entry.
		ConnectionManager.send_intent("set_trap", {"cardId": card_id})
		return

	if card_type == "shield":
		_show_error("", "Shield is reactive — wait for defense phase")
		return

	if _is_number_card(clicked_card):
		if GameModel.selected_factor_card_id == card_id:
			GameModel.selected_factor_card_id = ""
		else:
			GameModel.selected_factor_card_id = card_id
		_render_from_model()
		return

	## The 'Eval' action card is consumed by eval_function — clicking it is
	## a shortcut for the Evaluate button once an Anchor is selected.
	if subtype == "Eval":
		if not _try_send_eval():
			_show_error("", "Needs: play phase, an active board, and a selected Anchor")
		return

	## Composition opens the targeting bar's two-board pick (any mode):
	## outer board, then inner board, then the outer's variable — sending
	## play_card {target: self_board=outer, secondaryBoardId: inner,
	## variable?} when done. Fewer than two own active boards can't
	## compose at all, so the bar refuses to open.
	if card_type == "composition":
		_begin_target_flow("composition", card_id, card_type)
		return

	## Variable Isolation overlay (server modes.ts offensiveTargeting):
	## derivative/limit may strike an OPPONENT board — the mode's only kill
	## mechanic — so in VI they divert to the targeting bar's "vi_strike"
	## flow (one board pick over every active board, then variable)
	## instead of the self_board fallthrough. Outside VI the fallthrough
	## shape below is unchanged. confirmed_mode is the room's
	## authoritative mode echoed by `joined` (a seat reclaim keeps the
	## room's mode regardless of the picker's request).
	if (card_type == "derivative" or card_type == "limit") and ConnectionManager.confirmed_mode == "variable_isolation":
		_begin_target_flow("vi_strike", card_id, card_type)
		return

	## Board-scoped plays default to the first active own board. Intended
	## fallthrough citizens: addTerm, integral, derivative/limit outside VI,
	## and addBoard/artifactTheorem — whose routed commands mint their own
	## board / need no target, so the harmless self_board target rides
	## along. Anything unrecognized lands here too; the server revalidates.
	var board_id: String = _first_active_board_id(local_player)
	var target: Dictionary = {"kind": "self_board", "id": board_id} if board_id != "" else {"kind": "none"}
	ConnectionManager.send_intent("play_card", {
		"cardId": card_id,
		"target": target,
	})


func _update_action_button_states(local_player: Dictionary) -> void:
	var phase: String = String(GameModel.state.get("phase", ""))
	var is_local_turn: bool = GameModel.is_local_turn()

	## End Turn is only meaningful in the local play phase — enabling it in
	## waiting/construction/draw just earns a server rejection. During
	## defense the defender answers via the banner's Pass button instead
	## (which also sends end_turn).
	end_turn_button.disabled = not is_local_turn or phase != "play"

	var has_active_board: bool = _first_active_board_id(local_player) != ""
	var has_eval_card: bool = false
	for card in local_player.get("hand", []):
		if String(card.get("subtype", "")) == "Eval":
			has_eval_card = true
			break

	## evalLegal/drawsRemaining are server-computed advisory flags on the
	## local player's own snapshot entry (wave-10 T6) — they only gate the
	## UI; the server still validates every intent. evalLegal already
	## encodes play-phase + turn-owner + live-board + Anchor + Eval-card;
	## the label below still reads the local hand only to explain which
	## prerequisite is missing.
	var eval_legal: bool = bool(local_player.get("evalLegal", false))
	evaluate_button.visible = has_active_board
	evaluate_button.disabled = (
		not eval_legal
		or GameModel.selected_variable_value_card_id == ""
	)
	if not has_eval_card:
		evaluate_button.text = "Needs Evaluate card"
	elif GameModel.selected_variable_value_card_id == "":
		evaluate_button.text = "Select Anchor + Evaluate"
	else:
		evaluate_button.text = "Evaluate"

	## drawsRemaining is 2 while the local draw step is open, 0 otherwise.
	var draws_remaining: int = int(local_player.get("drawsRemaining", 0))
	var can_draw: bool = phase == "draw" and draws_remaining > 0
	draw_fcc_button.disabled = not can_draw
	draw_number_button.disabled = not can_draw
	draw_action_button.disabled = not can_draw
	_update_draw_button_labels()


## Restores the draw-button captions, tagging the armed deck with " ·1".
func _update_draw_button_labels() -> void:
	var buttons: Dictionary = {
		"fcc": draw_fcc_button,
		"number": draw_number_button,
		"action": draw_action_button,
	}
	for deck in buttons:
		var button: Button = buttons[deck]
		button.text = String(DECK_BUTTON_BASE_TEXT[deck]) + (" ·1" if _armed_deck == deck else "")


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
	ConnectionManager.send_intent("draw_cards", {
		"deckChoices": choices,
	})


func _on_end_turn_pressed() -> void:
	ConnectionManager.send_intent("end_turn", {})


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
	_try_send_eval()
