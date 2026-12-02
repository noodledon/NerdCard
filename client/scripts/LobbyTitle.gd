## Reading Room title screen — felt, wordmark, mode cards, sit-down row.
##
## game.gd owns the node paths and `_dress_chrome()` (teal/brass leftovers).
## Styles here are applied deferred so they win that pass without editing game.gd.
class_name LobbyTitle
extends Control

const INK_BTN := Color(0.102, 0.071, 0.024)
const MODE_COPY := [
	{
		"title": "NerdiClash",
		"body": "Four ways out: zero their HP, isolate their variables, dominate a showdown, or collapse their last board.",
		"tag": "standard",
	},
	{
		"title": "Variable Isolation",
		"body": "One way out: cage every enemy board down to a single variable, then hold the net for three turns.",
		"tag": "siege",
	},
	{
		"title": "Classic Clash",
		"body": "Straight HP war. No net, no cage. Evaluate harder and hit faster than they do.",
		"tag": "fast",
	},
]

@onready var _name_edit: LineEdit = $Margin/Column/IdentityRow/NameLineEdit
@onready var _room_edit: LineEdit = $Margin/Column/IdentityRow/RoomLineEdit
@onready var _mode_option: OptionButton = $Margin/Column/IdentityRow/ModeOption
@onready var _ip_edit: LineEdit = $Margin/Column/ServerRow/IpLineEdit
@onready var _connect: Button = $Margin/Column/ButtonRow/ConnectButton
@onready var _refresh: Button = $Margin/Column/ButtonRow/RefreshRoomsButton
@onready var _status: Label = $Margin/Column/StatusLabel
@onready var _stats: Label = $Margin/Column/StatsLabel
@onready var _rooms: VBoxContainer = $Margin/Column/RoomsVBox
@onready var _mode_row: HBoxContainer = $Margin/Column/ModeRow
@onready var _brand_nerdi: Label = $Margin/Column/Brand/BrandFrame/BrandPad/BrandInner/BrandRow/Nerdi
@onready var _brand_card: Label = $Margin/Column/Brand/BrandFrame/BrandPad/BrandInner/BrandRow/CardEm
@onready var _tagline: Label = $Margin/Column/Tagline
@onready var _lede: Label = $Margin/Column/Lede
@onready var _foot: Label = $Margin/Column/Foot

var _shown_mode: int = 0
var _mode_buttons: Array[Button] = []


func _ready() -> void:
	resized.connect(queue_redraw)
	var margin := get_node_or_null("Margin") as Control
	if margin:
		margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_style_brand()
	_wire_mode_cards()
	_style_rooms_theme()
	_rooms.child_entered_tree.connect(_on_room_child)
	_apply_chrome()
	# game.gd `_dress_chrome` runs in the parent `_ready` after this one.
	call_deferred("_apply_chrome")
	set_process(true)


func _process(_delta: float) -> void:
	if not visible or _mode_option == null:
		return
	var idx: int = _mode_option.selected
	if idx < 0:
		idx = 0
	if idx != _shown_mode:
		_shown_mode = idx
		_paint_mode_cards()


func _style_brand() -> void:
	ReadingRoom.apply_label(_brand_nerdi, ReadingRoom.serif_bold(), 64, ReadingRoom.CHALK)
	ReadingRoom.apply_label(_brand_card, ReadingRoom.serif_italic(), 64, ReadingRoom.BRASS)
	ReadingRoom.apply_label(_tagline, ReadingRoom.mono(), 11, ReadingRoom.RED_2)
	_tagline.uppercase = true
	ReadingRoom.apply_label(_lede, ReadingRoom.serif(), 18, ReadingRoom.CHALK_2)
	ReadingRoom.apply_label(_foot, ReadingRoom.mono(), 11, ReadingRoom.CHALK_3)
	_foot.uppercase = true


func _wire_mode_cards() -> void:
	_mode_buttons.clear()
	for i in range(_mode_row.get_child_count()):
		var btn := _mode_row.get_child(i) as Button
		if btn == null:
			continue
		var idx := _mode_buttons.size()
		_mode_buttons.append(btn)
		btn.pressed.connect(_on_mode_pressed.bind(idx))
		btn.mouse_entered.connect(_on_mode_hover.bind(idx, true))
		btn.mouse_exited.connect(_on_mode_hover.bind(idx, false))
		_style_mode_copy(btn, idx)
	_paint_mode_cards()


func _style_mode_copy(btn: Button, idx: int) -> void:
	if idx < 0 or idx >= MODE_COPY.size():
		return
	var copy: Dictionary = MODE_COPY[idx]
	var title := btn.get_node_or_null("Inner/Title") as Label
	var body := btn.get_node_or_null("Inner/Body") as Label
	var tag := btn.get_node_or_null("Inner/TagWrap/Tag") as Label
	if title != null:
		title.text = String(copy["title"])
		ReadingRoom.apply_label(title, ReadingRoom.serif_bold(), 18, ReadingRoom.CHALK)
	if body != null:
		body.text = String(copy["body"])
		ReadingRoom.apply_label(body, ReadingRoom.sans(), 12, ReadingRoom.CHALK_3)
	if tag != null:
		tag.text = String(copy["tag"])
		tag.uppercase = true
		ReadingRoom.apply_label(tag, ReadingRoom.mono(), 10, ReadingRoom.CHALK_3)


func _on_mode_pressed(idx: int) -> void:
	if _mode_option != null and idx >= 0 and idx < _mode_option.item_count:
		_mode_option.select(idx)
	_shown_mode = idx
	_paint_mode_cards()


func _on_mode_hover(idx: int, inside: bool) -> void:
	if idx < 0 or idx >= _mode_buttons.size():
		return
	var on := idx == _shown_mode
	_paint_one_mode(_mode_buttons[idx], on, inside and not on)


func _paint_mode_cards() -> void:
	for i in range(_mode_buttons.size()):
		_paint_one_mode(_mode_buttons[i], i == _shown_mode, false)


func _paint_one_mode(btn: Button, on: bool, hover: bool) -> void:
	var sb := _mode_box(on, hover)
	btn.add_theme_stylebox_override("normal", sb)
	btn.add_theme_stylebox_override("hover", _mode_box(on, true))
	btn.add_theme_stylebox_override("pressed", _mode_box(true, false))
	btn.add_theme_stylebox_override("focus", _mode_box(on, hover))
	btn.add_theme_stylebox_override("disabled", sb)
	var tag := btn.get_node_or_null("Inner/TagWrap/Tag") as Label
	var wrap := btn.get_node_or_null("Inner/TagWrap") as PanelContainer
	if tag != null:
		tag.add_theme_color_override("font_color", ReadingRoom.BRASS if on else ReadingRoom.CHALK_3)
	if wrap != null:
		wrap.add_theme_stylebox_override("panel", _tag_chip(on))


func _mode_box(on: bool, hover: bool) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	if on:
		sb.bg_color = ReadingRoom.PIT_BRASS
	elif hover:
		sb.bg_color = ReadingRoom.PANEL_3
	else:
		sb.bg_color = ReadingRoom.PANEL_2
	sb.set_corner_radius_all(3)
	sb.set_border_width_all(1)
	if on:
		sb.border_color = ReadingRoom.BRASS
		sb.shadow_color = Color(ReadingRoom.BRASS_2.r, ReadingRoom.BRASS_2.g, ReadingRoom.BRASS_2.b, 0.55)
		sb.shadow_size = 2
	elif hover:
		sb.border_color = Color(ReadingRoom.BRASS.r, ReadingRoom.BRASS.g, ReadingRoom.BRASS.b, 0.5)
		sb.shadow_color = Color(0, 0, 0, 0.55)
		sb.shadow_size = 12
		sb.shadow_offset = Vector2(0, 8)
	else:
		sb.border_color = ReadingRoom.LINE_LIT
	sb.content_margin_left = 18
	sb.content_margin_right = 18
	sb.content_margin_top = 17
	sb.content_margin_bottom = 17
	return sb


func _tag_chip(on: bool) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0, 0, 0, 0)
	sb.set_corner_radius_all(2)
	sb.set_border_width_all(1)
	sb.border_color = Color(ReadingRoom.BRASS.r, ReadingRoom.BRASS.g, ReadingRoom.BRASS.b, 0.45) if on else Color(0.937, 0.902, 0.831, 0.18)
	sb.content_margin_left = 8
	sb.content_margin_right = 8
	sb.content_margin_top = 4
	sb.content_margin_bottom = 4
	return sb


func _apply_chrome() -> void:
	_style_field(_name_edit, true)
	_style_field(_room_edit, false)
	_style_field(_ip_edit, false)
	_style_brass(_connect)
	_connect.text = "SIT DOWN"
	_style_line(_refresh)
	ReadingRoom.apply_label(_status, ReadingRoom.mono(), 11, ReadingRoom.CHALK_2)
	_status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	ReadingRoom.apply_label(_stats, ReadingRoom.mono(), 11, ReadingRoom.CHALK_3)
	_stats.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_mode_option.visible = false
	_mode_option.custom_minimum_size = Vector2.ZERO
	_paint_mode_cards()


func _style_field(field: LineEdit, hero: bool) -> void:
	field.add_theme_font_override("font", ReadingRoom.mono())
	field.add_theme_font_size_override("font_size", 13 if hero else 11)
	field.add_theme_color_override("font_color", ReadingRoom.CHALK)
	field.add_theme_color_override("font_placeholder_color", ReadingRoom.CHALK_3)
	field.add_theme_color_override("caret_color", ReadingRoom.BRASS)
	field.add_theme_stylebox_override("normal", _field_box(false, hero))
	field.add_theme_stylebox_override("focus", _field_box(true, hero))
	field.add_theme_stylebox_override("read_only", _field_box(false, hero))
	if hero:
		field.alignment = HORIZONTAL_ALIGNMENT_CENTER
		field.custom_minimum_size = Vector2(220, 48)


func _field_box(focused: bool, hero: bool) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = ReadingRoom.PANEL_3
	sb.set_corner_radius_all(3)
	sb.set_border_width_all(1)
	sb.border_color = ReadingRoom.BRASS if focused else ReadingRoom.LINE_LIT
	var pad := 14 if hero else 10
	sb.content_margin_left = pad
	sb.content_margin_right = pad
	sb.content_margin_top = 12 if hero else 8
	sb.content_margin_bottom = 12 if hero else 8
	return sb


func _style_brass(button: Button) -> void:
	button.add_theme_font_override("font", ReadingRoom.mono_medium())
	button.add_theme_font_size_override("font_size", 11)
	button.add_theme_color_override("font_color", INK_BTN)
	button.add_theme_color_override("font_hover_color", INK_BTN)
	button.add_theme_color_override("font_pressed_color", INK_BTN)
	button.add_theme_color_override("font_focus_color", INK_BTN)
	button.add_theme_color_override("font_disabled_color", ReadingRoom.CHALK_3)
	var solid := ReadingRoom.brass_button()
	var hover := ReadingRoom.brass_button()
	hover.bg_color = ReadingRoom.BRASS.lightened(0.08)
	var pressed := ReadingRoom.brass_button()
	pressed.bg_color = ReadingRoom.BRASS_2
	var dead := ReadingRoom.brass_button()
	dead.bg_color = ReadingRoom.PIT
	dead.shadow_size = 0
	button.add_theme_stylebox_override("normal", solid)
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", pressed)
	button.add_theme_stylebox_override("focus", solid)
	button.add_theme_stylebox_override("hover_pressed", pressed)
	button.add_theme_stylebox_override("disabled", dead)
	button.custom_minimum_size = Vector2(160, 48)


func _style_line(button: Button) -> void:
	button.add_theme_font_override("font", ReadingRoom.mono())
	button.add_theme_font_size_override("font_size", 11)
	button.add_theme_color_override("font_color", ReadingRoom.CHALK_2)
	button.add_theme_color_override("font_hover_color", ReadingRoom.CHALK)
	button.add_theme_color_override("font_pressed_color", ReadingRoom.CHALK)
	button.add_theme_color_override("font_disabled_color", ReadingRoom.CHALK_3)
	var line := ReadingRoom.ink_button()
	var hover := ReadingRoom.ink_button()
	hover.bg_color = ReadingRoom.PIT
	hover.border_color = ReadingRoom.CHALK_3
	button.add_theme_stylebox_override("normal", line)
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", hover)
	button.add_theme_stylebox_override("focus", line)
	button.add_theme_stylebox_override("hover_pressed", hover)
	button.add_theme_stylebox_override("disabled", line)
	button.custom_minimum_size = Vector2(120, 48)


func _style_rooms_theme() -> void:
	var theme := Theme.new()
	var line := ReadingRoom.ink_button()
	line.content_margin_top = 8
	line.content_margin_bottom = 8
	var hover := ReadingRoom.ink_button()
	hover.bg_color = ReadingRoom.PANEL_3
	hover.border_color = ReadingRoom.BRASS_2
	hover.content_margin_top = 8
	hover.content_margin_bottom = 8
	theme.set_stylebox("normal", "Button", line)
	theme.set_stylebox("hover", "Button", hover)
	theme.set_stylebox("pressed", "Button", hover)
	theme.set_stylebox("focus", "Button", line)
	theme.set_stylebox("disabled", "Button", line)
	theme.set_font("font", "Button", ReadingRoom.mono())
	theme.set_font_size("font_size", "Button", 11)
	theme.set_color("font_color", "Button", ReadingRoom.CHALK_2)
	theme.set_color("font_hover_color", "Button", ReadingRoom.CHALK)
	theme.set_font("font", "Label", ReadingRoom.mono())
	theme.set_font_size("font_size", "Label", 11)
	theme.set_color("font_color", "Label", ReadingRoom.CHALK_3)
	_rooms.theme = theme


func _on_room_child(node: Node) -> void:
	if node is Button:
		var btn := node as Button
		btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
		btn.add_theme_font_override("font", ReadingRoom.mono())
		btn.add_theme_font_size_override("font_size", 11)
	elif node is Label:
		var label := node as Label
		ReadingRoom.apply_label(label, ReadingRoom.mono(), 11, ReadingRoom.CHALK_3)
		label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
