## Reading Room game-over sheet. Radial felt scrim + cream paper stamp.
## Deferred so game.gd `_dress_chrome` does not leave the rematch button teal.
extends ColorRect

@onready var _box: PanelContainer = $GameOverCenter/GameOverBox
@onready var _vbox: VBoxContainer = $GameOverCenter/GameOverBox/GameOverVBox
@onready var _result: Label = $GameOverCenter/GameOverBox/GameOverVBox/GameOverResult
@onready var _detail: Label = $GameOverCenter/GameOverBox/GameOverVBox/GameOverDetail
@onready var _rematch: Button = $GameOverCenter/GameOverBox/GameOverVBox/RematchButton

var _last_result := ""
var _stamp_tw: Tween


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_STOP
	_install_scrim()
	_result.resized.connect(_center_stamp)
	visibility_changed.connect(_on_visibility)
	set_process(visible)
	_apply()
	call_deferred("_apply")


func _on_visibility() -> void:
	set_process(visible)
	if visible:
		modulate.a = 1.0
		mouse_filter = Control.MOUSE_FILTER_STOP
		_apply()
		_stamp_in()
	else:
		modulate.a = 0.0
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		if _stamp_tw != null and _stamp_tw.is_valid():
			_stamp_tw.kill()
			_stamp_tw = null


func _stamp_in() -> void:
	_result.pivot_offset = _result.size * 0.5
	_result.rotation_degrees = -16.0
	_result.scale = Vector2(1.9, 1.9)
	_result.modulate.a = 0.0
	_box.pivot_offset = _box.size * 0.5
	_box.scale = Vector2(0.982, 0.982)
	_box.rotation_degrees = 0.7
	if _stamp_tw != null and _stamp_tw.is_valid():
		_stamp_tw.kill()
	var tw := create_tween()
	_stamp_tw = tw
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(_result, "modulate:a", 1.0, 0.18)
	tw.parallel().tween_property(_result, "scale", Vector2(0.98, 0.98), 0.38)
	tw.parallel().tween_property(_result, "rotation_degrees", -2.0, 0.38)
	tw.parallel().tween_property(_box, "scale", Vector2.ONE, 0.38)
	tw.parallel().tween_property(_box, "rotation_degrees", 0.0, 0.38)
	tw.tween_property(_result, "scale", Vector2.ONE, 0.16)
	tw.parallel().tween_property(_result, "rotation_degrees", -3.0, 0.16)
	var table := get_parent().get_node_or_null("Table")
	if table != null and table.get("fx") != null and _result.text.contains("Win"):
		table.fx.confetti()


func _process(_delta: float) -> void:
	if _result.text != _last_result:
		_sync_stamp()


func _install_scrim() -> void:
	var sh := Shader.new()
	sh.code = """shader_type canvas_item;
void fragment() {
	vec2 p = (UV - vec2(0.5, 0.42)) / vec2(0.60, 0.45);
	float d = length(p);
	vec3 a = vec3(0.110, 0.094, 0.075);
	vec3 b = vec3(0.047, 0.039, 0.027);
	vec3 col = mix(a, b, smoothstep(0.0, 0.78, d));
	COLOR = vec4(col, 0.96);
}
"""
	var mat := ShaderMaterial.new()
	mat.shader = sh
	material = mat
	color = Color(1, 1, 1, 1)


func _apply() -> void:
	ReadingRoom.dress_sheet(_box, 4.0)
	_box.clip_contents = false
	ReadingRoom.pad_vbox(_vbox, 28, 20)
	_vbox.add_theme_constant_override("separation", 18)
	_vbox.alignment = BoxContainer.ALIGNMENT_CENTER
	ReadingRoom.apply_label(_result, ReadingRoom.serif(), 58, ReadingRoom.RED)
	_result.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_result.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_result.rotation_degrees = -3.0
	_result.add_theme_stylebox_override("normal", _stamp_box(ReadingRoom.RED))
	ReadingRoom.apply_label(_detail, ReadingRoom.mono(), 12, ReadingRoom.INK_2)
	_detail.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_detail.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_style_rematch()
	_center_stamp()
	_sync_stamp()


func _style_rematch() -> void:
	var cream := ReadingRoom.PAPER
	_rematch.add_theme_font_override("font", ReadingRoom.mono_medium())
	_rematch.add_theme_font_size_override("font_size", 11)
	_rematch.add_theme_color_override("font_color", cream)
	_rematch.add_theme_color_override("font_hover_color", cream)
	_rematch.add_theme_color_override("font_pressed_color", cream)
	_rematch.add_theme_color_override("font_disabled_color", ReadingRoom.INK_4)
	var red := ReadingRoom.red_button()
	var hover := ReadingRoom.red_button()
	hover.bg_color = ReadingRoom.RED_2
	var dead := ReadingRoom.red_button()
	dead.bg_color = ReadingRoom.PAPER_3
	_rematch.add_theme_stylebox_override("normal", red)
	_rematch.add_theme_stylebox_override("hover", hover)
	_rematch.add_theme_stylebox_override("pressed", red)
	_rematch.add_theme_stylebox_override("focus", red)
	_rematch.add_theme_stylebox_override("disabled", dead)
	_rematch.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_rematch.custom_minimum_size = Vector2(160, 44)


func _sync_stamp() -> void:
	_last_result = _result.text
	var win := _last_result.contains("Win")
	var ink := ReadingRoom.RED if win else ReadingRoom.INK_2
	_result.add_theme_color_override("font_color", ink)
	_result.add_theme_stylebox_override("normal", _stamp_box(ink))
	_ensure_stamp_inner(ink)
	_style_rematch()


func _stamp_box(ink: Color) -> StyleBoxFlat:
	# CSS `border: 3px double` is two hairlines inside a 3px band. No drop shadow.
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0, 0, 0, 0)
	sb.set_border_width_all(1)
	sb.border_color = ink
	sb.shadow_size = 0
	sb.anti_aliasing = false
	sb.content_margin_left = 26
	sb.content_margin_right = 26
	sb.content_margin_top = 12
	sb.content_margin_bottom = 12
	return sb


func _ensure_stamp_inner(ink: Color) -> void:
	var inner := _result.get_node_or_null("StampInner") as Panel
	if inner == null:
		inner = Panel.new()
		inner.name = "StampInner"
		inner.mouse_filter = Control.MOUSE_FILTER_IGNORE
		inner.set_anchors_preset(Control.PRESET_FULL_RECT)
		inner.offset_left = 2
		inner.offset_top = 2
		inner.offset_right = -2
		inner.offset_bottom = -2
		_result.add_child(inner)
	var box := StyleBoxFlat.new()
	box.bg_color = Color(0, 0, 0, 0)
	box.set_border_width_all(1)
	box.border_color = ink
	box.shadow_size = 0
	box.anti_aliasing = false
	inner.add_theme_stylebox_override("panel", box)


func _center_stamp() -> void:
	_result.pivot_offset = _result.size * 0.5
