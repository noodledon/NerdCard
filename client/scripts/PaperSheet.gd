## Cream paper panel — title-screen slips and overlay sheets.
## Paints the Reading Room stock (paper wash, hairline, optional rules).
class_name PaperSheet
extends Control

@export var glyph: String = "π"
@export var caption: String = "pi"
@export var accent: Color = Color(0.263, 0.388, 0.427)
@export var ruled: bool = true
@export var show_mark: bool = true

var _glyph_label: Label
var _caption_label: Label


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	if custom_minimum_size == Vector2.ZERO:
		custom_minimum_size = Vector2(104, 146)
	if size.x < 8.0 or size.y < 8.0:
		size = custom_minimum_size
	resized.connect(_on_resized)
	if show_mark:
		_ensure_marks()
	ReadingRoom.dress_paper(self, 3.0, 0.0, 13.0, 0.0)
	queue_redraw()


func _on_resized() -> void:
	_place_marks()
	queue_redraw()


func _ensure_marks() -> void:
	if _glyph_label != null:
		return
	_glyph_label = Label.new()
	_glyph_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_glyph_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_glyph_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_glyph_label.text = glyph
	ReadingRoom.apply_label(_glyph_label, ReadingRoom.serif_italic(), 38, accent)
	add_child(_glyph_label)

	_caption_label = Label.new()
	_caption_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_caption_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_caption_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_caption_label.text = caption
	_caption_label.uppercase = true
	ReadingRoom.apply_label(_caption_label, ReadingRoom.mono(), 10, ReadingRoom.INK_3)
	add_child(_caption_label)
	_place_marks()


func _place_marks() -> void:
	if _glyph_label == null:
		return
	_glyph_label.position = Vector2(4.0, size.y * 0.16)
	_glyph_label.size = Vector2(size.x - 8.0, size.y * 0.52)
	_caption_label.position = Vector2(6.0, size.y * 0.70)
	_caption_label.size = Vector2(size.x - 12.0, size.y * 0.22)


func _draw() -> void:
	pass
