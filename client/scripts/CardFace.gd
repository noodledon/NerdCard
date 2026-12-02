## Cream paper slip. CardButton owns the words and calls present().
## This node paints the Reading Room card: edge stripe, italic glyph,
## name, clamped desc, rarity/role foot. Mouse is ignored here.
##
## Hover lifts this child. The button's layout size does not change, so
## the hand row does not reflow and the card under the cursor stays.

extends PanelContainer

const FACE_SIZE := Vector2(136, 190)
const LIFT_Y := -34.0
const LIFT_SCALE := Vector2(1.055, 1.055)

@onready var _edge: ColorRect = $Inner/Edge
@onready var _kind_label: Label = $Inner/Margin/Column/KindLabel
@onready var _glyph_label: Label = $Inner/Margin/Column/GlyphLabel
@onready var _name_label: Label = $Inner/Margin/Column/NameLabel
@onready var _desc_label: Label = $Inner/Margin/Column/DescLabel
@onready var _rule: ColorRect = $Inner/Margin/Column/Rule
@onready var _rarity_label: Label = $Inner/Margin/Column/Foot/RarityLabel
@onready var _cost_label: Label = $Inner/Margin/Column/Foot/CostLabel

var _accent: Color = Color(0.263, 0.388, 0.427)
var _rarity: Color = Color(0.62, 0.64, 0.68)
var _pip_count := 1
var _selected := false
var _hovered := false
var _dim := false
var _playable := false
var _role := ""
var _kind_text := ""
var _paper: ShaderMaterial
var _glow_t := 0.0
var _dealt := false


func _ready() -> void:
	custom_minimum_size = FACE_SIZE
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	clip_contents = false
	_silence(self)
	_paper = ReadingRoom.dress_paper(self, 4.0, 3.0, 24.0, 1.0)
	if _edge:
		_edge.visible = false
	var margin := get_node_or_null("Inner/Margin") as MarginContainer
	if margin:
		margin.add_theme_constant_override("margin_left", 12)
		margin.add_theme_constant_override("margin_right", 12)
	var inner_w := maxf(104.0, FACE_SIZE.x - 22.0)
	_name_label.custom_minimum_size = Vector2(inner_w, 40)
	_name_label.clip_text = false
	_name_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_name_label.max_lines_visible = 2
	_name_label.text_overrun_behavior = TextServer.OVERRUN_NO_TRIMMING
	_name_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_name_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_desc_label.custom_minimum_size = Vector2(inner_w, 0)
	_desc_label.clip_text = true
	_desc_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_desc_label.max_lines_visible = 3
	_desc_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	_desc_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_desc_label.vertical_alignment = VERTICAL_ALIGNMENT_TOP
	_glyph_label.custom_minimum_size = Vector2(0, 56)
	_kind_label.uppercase = true
	_glyph_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_glyph_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_rule.color = _ink(0.16)
	_rule.custom_minimum_size = Vector2(0, 1)
	_paint()
	_deal_in()


@warning_ignore("unused_parameter")
func present(
	title: String,
	effect: String,
	role: String,
	rarity_color: Color,
	accent: Color,
	hint: String,
	selected: bool,
	dimmed: bool,
	sigil: String,
	pip_count: int,
	kind: String = ""
) -> void:
	_accent = accent
	_rarity = rarity_color
	_pip_count = clampi(pip_count, 1, 4)
	_selected = selected
	_dim = dimmed
	_role = role
	_kind_text = kind
	if _kind_label == null:
		return
	_kind_label.text = _kind_word()
	_glyph_label.text = sigil
	_name_label.text = _wrap_title(title)
	_desc_label.text = effect
	_rarity_label.text = _rarity_word()
	_cost_label.text = role.to_upper()
	_paint()


func set_hovered(on: bool) -> void:
	_hovered = on
	_paint()


func set_playable(on: bool) -> void:
	_playable = on
	set_process(on)
	if not on and _paper != null:
		_paper.set_shader_parameter("glow_amt", 0.0)
		_paper.set_shader_parameter("stripe_glow", 0.0)
	_paint()


func _paint() -> void:
	if _kind_label == null:
		return
	# Hover is a lift. The brass fog stays off the slip — HTML calls that glow soup.
	ReadingRoom.tint_paper(self, 1.0 if _dim else 0.0, 0.0)
	if _paper != null:
		_paper.set_shader_parameter("stripe", _accent)
		if _hovered or _selected or not _playable:
			_paper.set_shader_parameter("stripe_glow", 0.0)
		if not _hovered and not _selected and not _playable:
			_paper.set_shader_parameter("glow_amt", 0.0)
	ReadingRoom.apply_label(_kind_label, ReadingRoom.mono_medium(), 10, _accent)
	ReadingRoom.apply_label(_glyph_label, ReadingRoom.serif_italic(), 34, _accent)
	ReadingRoom.apply_label(_name_label, ReadingRoom.serif_bold(), 14, ReadingRoom.INK)
	ReadingRoom.apply_label(_desc_label, ReadingRoom.sans(), 11, ReadingRoom.INK_2)
	var rar_font: Font = ReadingRoom.mono_medium() if _is_legendary() else ReadingRoom.mono()
	var rar_color: Color = ReadingRoom.BRASS_2 if _is_legendary() else ReadingRoom.INK_3
	ReadingRoom.apply_label(_rarity_label, rar_font, 10, rar_color)
	ReadingRoom.apply_label(_cost_label, ReadingRoom.mono(), 10, ReadingRoom.INK_4)
	if _dim:
		modulate = Color(0.85, 0.85, 0.85)
	elif _dealt:
		modulate = Color.WHITE
	queue_redraw()


func _process(delta: float) -> void:
	if not _playable or _hovered or _selected:
		return
	_glow_t += delta
	# HTML edgeGlow is box-shadow on the 3px stripe, and hover sets animation:none.
	var wave := 0.5 + 0.5 * sin(_glow_t * TAU / 3.4)
	var pulse := lerpf(0.29, 1.0, wave)
	if _paper != null:
		_paper.set_shader_parameter("glow_amt", 0.0)
		_paper.set_shader_parameter("stripe_glow", pulse)


func _deal_in() -> void:
	# HandFan owns dealIn (Y+66, scale .92, stagger). Keep the face parked
	# so the fan tween is the only motion on the button.
	if _dealt:
		return
	_dealt = true
	position = Vector2.ZERO
	scale = Vector2.ONE
	modulate.a = 1.0


func _wrap_title(title: String) -> String:
	var colon := title.find(":")
	if colon > 0:
		return title.substr(0, colon) + "\n" + title.substr(colon + 1).strip_edges()
	var sp := title.find(" ")
	if sp > 0 and title.length() > 6:
		return title.substr(0, sp) + "\n" + title.substr(sp + 1)
	return title


func _kind_word() -> String:
	if not _kind_text.is_empty():
		return _kind_text
	if _accent.is_equal_approx(ReadingRoom.EDGE_FCC):
		return "fcc"
	if _accent.is_equal_approx(ReadingRoom.EDGE_NUMBER):
		return "number"
	if _accent.is_equal_approx(ReadingRoom.EDGE_ACTION):
		return "action"
	if _accent.is_equal_approx(ReadingRoom.EDGE_ANCHOR):
		return "anchor"
	if not _role.is_empty():
		return _role
	return ""


func _rarity_word() -> String:
	if _is_legendary():
		return "LEGENDARY"
	match _pip_count:
		2:
			return "RARE"
		3:
			return "EPIC"
		_:
			return "COMMON"


func _is_legendary() -> bool:
	if _pip_count >= 4:
		return true
	return _rarity.r > 0.7 and _rarity.g > 0.55 and _rarity.b < 0.45


func _ink(alpha: float) -> Color:
	return Color(ReadingRoom.INK.r, ReadingRoom.INK.g, ReadingRoom.INK.b, alpha)


func _silence(node: Node) -> void:
	if node is Control:
		(node as Control).mouse_filter = Control.MOUSE_FILTER_IGNORE
	for child in node.get_children():
		_silence(child)
