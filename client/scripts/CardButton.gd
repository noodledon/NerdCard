## CardButton — one instance per hand card.
##
## game.gd reconciles these by card id and updates them in place. A 10 Hz
## snapshot must not free the card under the cursor. This button presents
## CardFace (portrait, 2:3). The face ignores the mouse. The button keeps
## the click and the drag, and emits card_clicked(card_id) only.
##
## Hover lifts the face child. custom_minimum_size stays FACE_SIZE, so the
## hand row does not reflow. Dragging raises a preview; the real button
## stays in the hand until the server removes it.

extends Button
class_name CardButton

signal card_clicked(card_id: String)
signal drag_started(card_id: String)
signal drag_finished(card_id: String, success: bool, at: Vector2)

const CardFaceScene = preload("res://scenes/CardFace.tscn")

## Portrait locked for layout. Hover and drag move a child or a preview,
## never this size, so a snapshot cannot shove the card out from under
## the cursor.
const FACE_SIZE := Vector2(136, 190)

var card_id: String = ""
var card_type: String = ""
var card_subtype: String = ""

const FACE_BG: Color = Color(0.173, 0.173, 0.282)
const FACE_HOVER: Color = Color(0.216, 0.216, 0.337)
const FACE_PRESSED: Color = Color(0.137, 0.137, 0.227)
const FACE_BORDER: Color = Color(0.227, 0.227, 0.361)
const FACE_DISABLED: Color = Color(0.129, 0.129, 0.176)
const TEXT_COLOR: Color = Color(0.878, 0.878, 0.878)
const TEXT_DISABLED: Color = Color(0.42, 0.42, 0.49)
const SELECT_COLOR: Color = Color(0, 1, 0.533)

const RARITY_COLOR: Dictionary = {
	"common": Color(0.62, 0.64, 0.68),
	"rare": Color(0.267, 0.533, 1),
	"epic": Color(0.62, 0.4, 1),
	"legendary": Color(0.92, 0.76, 0.28),
}

## Display names for the frozen 41-card catalog. Hand snapshots carry `name`.
## This map is the fallback when that field is empty.
const CARD_NAMES: Dictionary = {
	"fcc-add-term-001": "Term Surge",
	"fcc-calc-derivative-001": "Flux Delta",
	"fcc-calc-integral-001": "Anti-Flux",
	"fcc-calc-definite-001": "Bounded Flux",
	"fcc-calc-limit-001": "Limit Break",
	"fcc-calc-continuity-001": "Seam Lens",
	"fcc-calc-integrable-001": "Integrable?",
	"fcc-nt-modular-001": "Mod Cage",
	"fcc-nt-theorem-001": "Fermat Echo",
	"fcc-nt-theorem-euler-001": "Euler Echo",
	"fcc-la-vector-001": "Vector Shift",
	"fcc-la-matrix-001": "Matrix Weave",
	"fcc-la-transform-001": "Transform Lens",
	"fcc-la-transform-rot-001": "Rotation Lens",
	"fcc-la-transform-ref-001": "Reflection Lens",
	"fcc-la-transform-proj-001": "Projection Lens",
	"fcc-la-transform-scale-001": "Scale Lens",
	"fcc-la-eigenvalue-001": "Eigen Lance",
	"fcc-la-rank-001": "Nullity Lance",
	"fcc-la-inverse-001": "Inverse Lance",
	"fcc-la-system-001": "Cramer's Lance",
	"act-offensive-001": "Power Spike",
	"act-shield-001": "Aegis Guard",
	"act-trap-001": "Snarecoded",
	"act-martial-theorem-001": "Pythagoras Strike",
	"act-artifact-theorem-001": "Euler's Ward",
	"act-special-add-board-001": "Second Foundation",
	"act-special-composition-001": "Nested Chaos",
	"act-special-force-eval-001": "Showdown",
	"act-eval-001": "Evaluate",
	"num-prime-2": "Two (2)",
	"num-prime-3": "Three (3)",
	"num-prime-5": "Five (5)",
	"num-irrational-pi": "Pi (π)",
	"num-irrational-e": "Euler's Number (e)",
	"num-irrational-phi": "Golden Ratio (φ)",
	"num-irrational-sqrt2": "√2",
	"num-irrational-sqrt3": "√3",
	"num-irrational-gamma": "γ",
	"num-irrational-log2": "log 2",
	"vvc-1": "Anchor: 2",
	"vvc-2": "Anchor: π",
	"vvc-3": "Anchor: 3",
	"vvc-4": "Anchor: 10",
	"vvc-5": "Anchor: -1",
}

## One plain sentence per catalog id. The formula stays on the board.
## The card says what a student does with it.
const CARD_EFFECTS: Dictionary = {
	"fcc-add-term-001": "Add a term to a board.",
	"fcc-calc-derivative-001": "Keep one variable.",
	"fcc-calc-integral-001": "Integrate a board.",
	"fcc-calc-definite-001": "Definite integral using two number cards as bounds. The numbers stay in hand.",
	"fcc-calc-limit-001": "Strip one variable.",
	"fcc-calc-continuity-001": "Repair a removable hole on your scalar board.",
	"fcc-calc-integrable-001": "Challenge an enemy board.",
	"fcc-nt-modular-001": "Rewrite a board modulo p.",
	"fcc-nt-theorem-001": "Strike an enemy board.",
	"fcc-nt-theorem-euler-001": "Strike an enemy board.",
	"fcc-la-vector-001": "Open a vector board.",
	"fcc-la-matrix-001": "Open a matrix board.",
	"fcc-la-transform-001": "Factor a matrix board.",
	"fcc-la-transform-rot-001": "Rotate a live 2-D board 90° counterclockwise.",
	"fcc-la-transform-ref-001": "Reflect a live 2-D board through the x-axis.",
	"fcc-la-transform-proj-001": "Project a live 2-D board onto the x-axis.",
	"fcc-la-transform-scale-001": "Scale a live 2-D board by 2.",
	"fcc-la-eigenvalue-001": "Strike a matrix board.",
	"fcc-la-rank-001": "Write a live board's rank onto its dimension.",
	"fcc-la-inverse-001": "Invert a live matrix board, or destroy a singular enemy matrix.",
	"fcc-la-system-001": "Solve Ax=b on a matrix and its matching vector.",
	"act-offensive-001": "Deal 5 HP. They may block.",
	"act-shield-001": "Absorb 10 HP in defense.",
	"act-trap-001": "Arm a trap; usable in defense.",
	"act-martial-theorem-001": "Deal 8 HP. They may block.",
	"act-artifact-theorem-001": "Halve the next hit.",
	"act-special-add-board-001": "Open a board in a new domain.",
	"act-special-composition-001": "Compose two boards of different domains.",
	"act-special-force-eval-001": "Both boards score now.",
	"act-eval-001": "Score a board with an Anchor.",
	"num-prime-2": "Multiply an attack by 2.",
	"num-prime-3": "Multiply an attack by 3.",
	"num-prime-5": "Multiply an attack by 5.",
	"num-irrational-pi": "Multiply an attack by π.",
	"num-irrational-e": "Multiply an attack by e.",
	"num-irrational-phi": "Multiply an attack by φ.",
	"num-irrational-sqrt2": "Multiply an attack by √2.",
	"num-irrational-sqrt3": "Multiply an attack by √3.",
	"num-irrational-gamma": "Multiply an attack by γ.",
	"num-irrational-log2": "Multiply an attack by log 2.",
	"vvc-1": "Pin: score with 2.",
	"vvc-2": "Pin: score with π.",
	"vvc-3": "Pin: score with 3.",
	"vvc-4": "Pin: score with 10.",
	"vvc-5": "Pin: score with −1.",
}

## Glyph from nerdicard-table-v3.html FACE.g. The name underneath is the real title.
const CARD_SIGILS: Dictionary = {
	"fcc-add-term-001": "+x",
	"fcc-calc-derivative-001": "d/dx",
	"fcc-calc-integral-001": "∫",
	"fcc-calc-definite-001": "∫ab",
	"fcc-calc-limit-001": "lim",
	"fcc-calc-continuity-001": "C⁰",
	"fcc-calc-integrable-001": "∫?",
	"fcc-nt-modular-001": "mod 7",
	"fcc-nt-theorem-001": "a^p",
	"fcc-nt-theorem-euler-001": "a^φ",
	"fcc-la-vector-001": "→v",
	"fcc-la-matrix-001": "[ ]",
	"fcc-la-transform-001": "L·U",
	"fcc-la-transform-rot-001": "rot",
	"fcc-la-transform-ref-001": "refl",
	"fcc-la-transform-proj-001": "proj",
	"fcc-la-transform-scale-001": "×2",
	"fcc-la-eigenvalue-001": "λ",
	"fcc-la-rank-001": "rk",
	"fcc-la-inverse-001": "A⁻¹",
	"fcc-la-system-001": "Ax=b",
	"act-offensive-001": "⚔",
	"act-shield-001": "⛨",
	"act-trap-001": "◇",
	"act-martial-theorem-001": "a²+b²",
	"act-artifact-theorem-001": "e^iπ",
	"act-special-add-board-001": "⊥",
	"act-special-composition-001": "∘",
	"act-special-force-eval-001": "!",
	"act-eval-001": "=",
	"num-prime-2": "2",
	"num-prime-3": "3",
	"num-prime-5": "5",
	"num-irrational-pi": "π",
	"num-irrational-e": "e",
	"num-irrational-phi": "φ",
	"num-irrational-sqrt2": "√2",
	"num-irrational-sqrt3": "√3",
	"num-irrational-gamma": "γ",
	"num-irrational-log2": "lg2",
	"vvc-1": "2",
	"vvc-2": "π",
	"vvc-3": "3",
	"vvc-4": "10",
	"vvc-5": "−1",
}

## FACE.k from nerdicard-table-v3.html — CardFace uppercases these.
const CARD_KINDS: Dictionary = {
	"fcc-add-term-001": "add term",
	"fcc-calc-derivative-001": "derivative",
	"fcc-calc-integral-001": "integral",
	"fcc-calc-definite-001": "definite",
	"fcc-calc-limit-001": "limit",
	"fcc-calc-continuity-001": "continuity",
	"fcc-calc-integrable-001": "integrable",
	"fcc-nt-modular-001": "modular",
	"fcc-nt-theorem-001": "theorem",
	"fcc-nt-theorem-euler-001": "theorem",
	"fcc-la-vector-001": "vector",
	"fcc-la-matrix-001": "matrix",
	"fcc-la-transform-001": "transform",
	"fcc-la-transform-rot-001": "transform",
	"fcc-la-transform-ref-001": "transform",
	"fcc-la-transform-proj-001": "transform",
	"fcc-la-transform-scale-001": "transform",
	"fcc-la-eigenvalue-001": "eigenvalue",
	"fcc-la-rank-001": "rank",
	"fcc-la-inverse-001": "inverse",
	"fcc-la-system-001": "linearSystem",
	"act-offensive-001": "offensive",
	"act-shield-001": "shield",
	"act-trap-001": "trap",
	"act-martial-theorem-001": "theorem",
	"act-artifact-theorem-001": "artifact",
	"act-special-add-board-001": "add board",
	"act-special-composition-001": "composition",
	"act-special-force-eval-001": "force eval",
	"act-eval-001": "eval",
	"num-prime-2": "prime",
	"num-prime-3": "prime",
	"num-prime-5": "prime",
	"num-irrational-pi": "irrational",
	"num-irrational-e": "irrational",
	"num-irrational-phi": "irrational",
	"num-irrational-sqrt2": "irrational",
	"num-irrational-sqrt3": "irrational",
	"num-irrational-gamma": "irrational",
	"num-irrational-log2": "irrational",
	"vvc-1": "anchor",
	"vvc-2": "anchor",
	"vvc-3": "anchor",
	"vvc-4": "anchor",
	"vvc-5": "anchor",
}

const PIP_COUNT: Dictionary = {
	"common": 1,
	"rare": 2,
	"epic": 3,
	"legendary": 4,
}

const CARD_RARITY: Dictionary = {
	"fcc-add-term-001": "common",
	"fcc-calc-derivative-001": "common",
	"fcc-calc-integral-001": "epic",
	"fcc-calc-definite-001": "epic",
	"fcc-calc-limit-001": "rare",
	"fcc-calc-continuity-001": "epic",
	"fcc-calc-integrable-001": "rare",
	"fcc-nt-modular-001": "common",
	"fcc-nt-theorem-001": "rare",
	"fcc-nt-theorem-euler-001": "rare",
	"fcc-la-vector-001": "epic",
	"fcc-la-matrix-001": "legendary",
	"fcc-la-transform-001": "epic",
	"fcc-la-transform-rot-001": "epic",
	"fcc-la-transform-ref-001": "epic",
	"fcc-la-transform-proj-001": "epic",
	"fcc-la-transform-scale-001": "epic",
	"fcc-la-eigenvalue-001": "legendary",
	"fcc-la-rank-001": "legendary",
	"fcc-la-inverse-001": "legendary",
	"fcc-la-system-001": "legendary",
	"act-offensive-001": "common",
	"act-shield-001": "common",
	"act-trap-001": "epic",
	"act-martial-theorem-001": "epic",
	"act-artifact-theorem-001": "legendary",
	"act-special-add-board-001": "epic",
	"act-special-composition-001": "epic",
	"act-special-force-eval-001": "epic",
	"act-eval-001": "common",
	"num-prime-2": "common",
	"num-prime-3": "common",
	"num-prime-5": "common",
	"num-irrational-pi": "epic",
	"num-irrational-e": "epic",
	"num-irrational-phi": "epic",
	"num-irrational-sqrt2": "epic",
	"num-irrational-sqrt3": "epic",
	"num-irrational-gamma": "epic",
	"num-irrational-log2": "epic",
	"vvc-1": "common",
	"vvc-2": "epic",
	"vvc-3": "common",
	"vvc-4": "epic",
	"vvc-5": "common",
}

## Untyped on purpose. CardFace has no class_name, so a Node annotation
## cannot see present() until the editor refreshes the global class cache.
var _face: Control
var _selected := false
var _role_hint := ""
var _title := ""
var _hovered := false
var _dimmed := false
var _suppress_click := false
var _preview: Control
var _prev_mouse := Vector2.ZERO


func _ready() -> void:
	pressed.connect(_on_pressed)
	mouse_entered.connect(_on_hover.bind(true))
	mouse_exited.connect(_on_hover.bind(false))
	custom_minimum_size = FACE_SIZE
	size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	size_flags_vertical = Control.SIZE_SHRINK_CENTER
	clip_contents = false
	text = ""
	focus_mode = Control.FOCUS_NONE
	mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	tooltip_text = ""
	for state_name in ["normal", "hover", "pressed", "focus", "disabled"]:
		add_theme_stylebox_override(state_name, StyleBoxEmpty.new())
	_face = CardFaceScene.instantiate() as Control
	if _face == null:
		return
	_face.set_anchors_preset(Control.PRESET_TOP_LEFT)
	_face.position = Vector2.ZERO
	_face.size = FACE_SIZE
	_face.custom_minimum_size = FACE_SIZE
	_face.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_face)
	_silence(_face)
	_refresh_face()


func _process(_delta: float) -> void:
	if _preview == null or not is_instance_valid(_preview):
		_preview = null
		return
	var mouse := get_global_mouse_position()
	var tilt := clampf((mouse.x - _prev_mouse.x) * 0.035, -0.38, 0.38)
	_prev_mouse = mouse
	_preview.rotation = lerpf(_preview.rotation, tilt, 0.45)


func set_card(card: Dictionary) -> void:
	card_id = String(card.get("id", ""))
	card_type = String(card.get("cardType", ""))
	card_subtype = String(card.get("subtype", ""))
	var raw_name: Variant = card.get("name", "")
	var title: String = String(raw_name) if raw_name != null else ""
	var catalog: String = String(CARD_NAMES.get(card_id, ""))
	if catalog != "":
		title = catalog
	if title == "":
		title = card_subtype if card_subtype != "" else card_id
	_title = title
	custom_minimum_size = FACE_SIZE
	_refresh_face()


## Situational second line ("waits for a hit"). The role mark stays Play / Pin / Hold.
func set_role_hint(hint: String) -> void:
	_role_hint = hint
	custom_minimum_size = FACE_SIZE
	_refresh_face()


func set_selected(selected: bool) -> void:
	_selected = selected
	custom_minimum_size = FACE_SIZE
	_refresh_face()
	var fan := get_parent()
	if fan != null and fan.has_method("layout_cards"):
		fan.call("layout_cards")


## Dim without disabling. Snarecoded stays clickable during play.
func set_dimmed(dimmed: bool) -> void:
	_dimmed = dimmed
	custom_minimum_size = FACE_SIZE
	_refresh_face()


func _on_pressed() -> void:
	if _suppress_click:
		_suppress_click = false
		return
	Sfx.play("click")
	card_clicked.emit(card_id)


func is_lifted() -> bool:
	return (_hovered and not _dimmed and not disabled) or _selected


func is_picked() -> bool:
	return _selected


func set_playable(on: bool) -> void:
	if _face != null:
		_face.call("set_playable", on and not _dimmed and not disabled)


func _on_hover(on: bool) -> void:
	_hovered = on and not disabled and _preview == null
	if _face != null:
		_face.call("set_hovered", _hovered)
	var fan := get_parent()
	if fan != null and fan.has_method("layout_cards"):
		fan.call("layout_cards")


## Drag starts after the cursor moves. A short click still emits pressed.
## The preview is a copy of the face. The button itself stays put.
func _get_drag_data(_at_position: Vector2) -> Variant:
	if disabled or _face == null:
		return null
	_suppress_click = true
	_hovered = false
	z_index = 0
	_face.call("set_hovered", false)
	modulate = Color(1, 1, 1, 0.38)
	var preview := _face.duplicate() as Control
	if preview == null:
		return null
	preview.position = Vector2.ZERO
	preview.size = FACE_SIZE
	preview.custom_minimum_size = FACE_SIZE
	preview.scale = Vector2.ONE
	preview.rotation = 0.0
	preview.pivot_offset = FACE_SIZE * 0.5
	preview.mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_drag_preview(preview)
	_preview = preview
	_prev_mouse = get_global_mouse_position()
	drag_started.emit(card_id)
	return {"kind": "nerdcard", "card_id": card_id}


func _notification(what: int) -> void:
	if what != NOTIFICATION_DRAG_END:
		return
	modulate = Color.WHITE
	var success := false
	var viewport := get_viewport()
	if viewport != null:
		success = viewport.gui_is_drag_successful()
	_preview = null
	drag_finished.emit(card_id, success, get_global_mouse_position())


func _refresh_face() -> void:
	if _face == null:
		return
	var effect: String = String(CARD_EFFECTS.get(card_id, ""))
	var rarity: String = String(CARD_RARITY.get(card_id, "common"))
	var pip: Color = RARITY_COLOR.get(rarity, RARITY_COLOR["common"])
	var pips: int = int(PIP_COUNT.get(rarity, 1))
	_face.call(
		"present",
		_title,
		effect,
		_foot_mark(),
		pip,
		_accent_for_card(),
		_role_hint,
		_selected,
		_dimmed or disabled,
		_sigil(),
		pips,
		_kind_word()
	)
	_face.call("set_hovered", _hovered and not disabled)


func _sigil() -> String:
	var mark := String(CARD_SIGILS.get(card_id, ""))
	if mark != "":
		return mark
	if _title.length() > 0:
		return _title.substr(0, 1)
	return "?"


## Foot mark from the HTML FACE catalog: anchors are once, everything else 1 act.
func _foot_mark() -> String:
	if card_subtype == "Anchor" or card_id.begins_with("vvc-"):
		return "once"
	return "1 act"


func _kind_word() -> String:
	var kind := String(CARD_KINDS.get(card_id, ""))
	if kind != "":
		return kind
	if card_subtype == "Anchor" or card_id.begins_with("vvc-"):
		return "anchor"
	if card_id.begins_with("fcc-"):
		return "fcc"
	if card_id.begins_with("num-"):
		return "number"
	if card_id.begins_with("act-"):
		return "action"
	return card_type


## Reading Room deck edges: FCC slate, number ochre, action crimson, Anchor plum.
func _accent_for_card() -> Color:
	if card_subtype == "Anchor" or card_id.begins_with("vvc-"):
		return ReadingRoom.EDGE_ANCHOR
	if card_id.begins_with("fcc-"):
		return ReadingRoom.EDGE_FCC
	if card_id.begins_with("num-"):
		return ReadingRoom.EDGE_NUMBER
	if card_id.begins_with("act-"):
		return ReadingRoom.EDGE_ACTION
	return _accent_for_type(card_type)


func _accent_for_type(type_str: String) -> Color:
	var t := type_str.to_lower()
	if t.contains("fcc"):
		return ReadingRoom.EDGE_FCC
	if t.contains("num"):
		return ReadingRoom.EDGE_NUMBER
	if t.contains("act"):
		return ReadingRoom.EDGE_ACTION
	return ReadingRoom.INK_3


func _silence(node: Node) -> void:
	if node is Control and node != self:
		(node as Control).mouse_filter = Control.MOUSE_FILTER_IGNORE
	for child in node.get_children():
		_silence(child)
