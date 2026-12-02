## Combat FX matching nerdicard-table-v3.html: floating numbers, sparks,
## slash, table shake, confetti, toast.
extends Control
class_name TableFx

const GLYPHS: PackedStringArray = ["π", "e", "φ", "∑", "∫", "λ", "∞", "√", "Δ"]

var _sparks: Array[Dictionary] = []
var _slashes: Array[Dictionary] = []
var _toast: Label
var _toast_tween: Tween
var _shake_node: Control
var _shake_tween: Tween
var _shake_origin := Vector2.ZERO


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_preset(Control.PRESET_FULL_RECT)
	z_index = 26
	_toast = Label.new()
	_toast.name = "Toast"
	_toast.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_toast.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_toast.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_toast.visible = false
	_toast.z_index = 60
	add_child(_toast)
	set_process(true)


func float_num(at: Vector2, text: String, kind: String = "dmg") -> void:
	var label := Label.new()
	label.text = text
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var col := ReadingRoom.BRASS
	if kind == "dmg":
		col = Color(0.898, 0.478, 0.427)
	elif kind == "neutral":
		col = ReadingRoom.CHALK_2
	ReadingRoom.apply_label(label, ReadingRoom.serif_bold(), 28, col)
	label.position = at - Vector2(40, 16)
	label.modulate.a = 0.0
	label.scale = Vector2(0.6, 0.6)
	label.pivot_offset = Vector2(40, 16)
	add_child(label)
	var tw := create_tween()
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(label, "modulate:a", 1.0, 0.12)
	tw.parallel().tween_property(label, "scale", Vector2(1.18, 1.18), 0.12)
	tw.parallel().tween_property(label, "position:y", label.position.y - 16.0, 0.12)
	tw.tween_property(label, "scale", Vector2.ONE, 0.14)
	tw.parallel().tween_property(label, "position:y", label.position.y - 28.0, 0.18)
	tw.tween_property(label, "modulate:a", 0.0, 0.7)
	tw.parallel().tween_property(label, "position:y", label.position.y - 64.0, 0.7)
	tw.tween_callback(label.queue_free)


func sparks(at: Vector2, n: int = 14) -> void:
	for i in n:
		var ang := randf() * TAU
		var dist := 30.0 + randf() * 70.0
		_sparks.append({
			"pos": at,
			"vel": Vector2(cos(ang), sin(ang)) * dist,
			"life": 0.6,
			"max": 0.6,
			"color": ReadingRoom.BRASS if randf() > 0.5 else ReadingRoom.PLUM,
		})
	queue_redraw()


func slash(from_pt: Vector2, to_pt: Vector2) -> void:
	var delta := to_pt - from_pt
	_slashes.append({
		"origin": from_pt,
		"angle": delta.angle(),
		"length": maxf(40.0, delta.length()),
		"life": 0.38,
		"max": 0.38,
	})
	queue_redraw()


func shake(node: Control) -> void:
	if node == null:
		return
	if _shake_tween != null and _shake_tween.is_valid():
		_shake_tween.kill()
		if _shake_node != null:
			_shake_node.position = _shake_origin
	_shake_node = node
	_shake_origin = node.position
	_shake_tween = create_tween()
	_shake_tween.tween_property(node, "position", _shake_origin + Vector2(-6, 2), 0.05)
	_shake_tween.tween_property(node, "position", _shake_origin + Vector2(5, -3), 0.08)
	_shake_tween.tween_property(node, "position", _shake_origin + Vector2(-4, 2), 0.09)
	_shake_tween.tween_property(node, "position", _shake_origin + Vector2(2, -1), 0.09)
	_shake_tween.tween_property(node, "position", _shake_origin, 0.11)


func confetti() -> void:
	var colors: Array[Color] = [
		ReadingRoom.BRASS, ReadingRoom.RED, ReadingRoom.SLATE, ReadingRoom.PLUM, ReadingRoom.PAPER,
	]
	for i in 56:
		var glyph := Label.new()
		glyph.text = GLYPHS[i % GLYPHS.size()]
		glyph.mouse_filter = Control.MOUSE_FILTER_IGNORE
		ReadingRoom.apply_label(glyph, ReadingRoom.serif_italic(), 12 + randi() % 22, colors[i % colors.size()])
		glyph.position = Vector2(randf() * size.x, -40.0 - randf() * 80.0)
		glyph.rotation = randf_range(-0.4, 0.4)
		glyph.z_index = 27
		add_child(glyph)
		var dur := 2.0 + randf() * 1.8
		var tw := create_tween()
		tw.set_trans(Tween.TRANS_LINEAR)
		tw.tween_interval(randf() * 0.6)
		tw.tween_property(glyph, "position:y", size.y + 40.0, dur)
		tw.parallel().tween_property(glyph, "rotation", randf_range(-TAU, TAU), dur)
		tw.parallel().tween_property(glyph, "modulate:a", 0.12, dur)
		tw.tween_callback(glyph.queue_free)


func toast(msg: String, bad := false) -> void:
	_toast.text = msg
	_toast.visible = true
	_toast.modulate.a = 0.0
	ReadingRoom.apply_label(
		_toast,
		ReadingRoom.mono(),
		11,
		Color(0.910, 0.690, 0.655) if bad else ReadingRoom.CHALK_2
	)
	var sb := StyleBoxFlat.new()
	sb.bg_color = ReadingRoom.FELT_2
	sb.set_corner_radius_all(3)
	sb.set_border_width_all(1)
	sb.border_color = Color(ReadingRoom.RED.r, ReadingRoom.RED.g, ReadingRoom.RED.b, 0.65) if bad else Color(0.937, 0.902, 0.831, 0.2)
	sb.content_margin_left = 18
	sb.content_margin_right = 18
	sb.content_margin_top = 10
	sb.content_margin_bottom = 10
	_toast.add_theme_stylebox_override("normal", sb)
	_toast.reset_size()
	_toast.position = Vector2((size.x - _toast.size.x) * 0.5, 50.0)
	if _toast_tween != null and _toast_tween.is_valid():
		_toast_tween.kill()
	_toast_tween = create_tween()
	_toast_tween.tween_property(_toast, "modulate:a", 1.0, 0.22)
	_toast_tween.parallel().tween_property(_toast, "position:y", 66.0, 0.22)
	_toast_tween.tween_interval(2.4)
	_toast_tween.tween_property(_toast, "modulate:a", 0.0, 0.3)
	_toast_tween.tween_callback(func() -> void: _toast.visible = false)


func _process(delta: float) -> void:
	var dirty := false
	var i := 0
	while i < _sparks.size():
		var s: Dictionary = _sparks[i]
		s["life"] = float(s["life"]) - delta
		var t := 1.0 - clampf(float(s["life"]) / float(s["max"]), 0.0, 1.0)
		s["pos"] = Vector2(s["pos"]) + Vector2(s["vel"]) * delta * (1.0 - t)
		_sparks[i] = s
		if float(s["life"]) <= 0.0:
			_sparks.remove_at(i)
		else:
			i += 1
		dirty = true
	i = 0
	while i < _slashes.size():
		var sl: Dictionary = _slashes[i]
		sl["life"] = float(sl["life"]) - delta
		_slashes[i] = sl
		if float(sl["life"]) <= 0.0:
			_slashes.remove_at(i)
		else:
			i += 1
		dirty = true
	if dirty:
		queue_redraw()


func _draw() -> void:
	for s in _sparks:
		var t := clampf(float(s["life"]) / float(s["max"]), 0.0, 1.0)
		var col: Color = s["color"]
		col.a = t
		draw_circle(s["pos"], 1.4 + 1.6 * t, col)
	for sl in _slashes:
		var t := 1.0 - clampf(float(sl["life"]) / float(sl["max"]), 0.0, 1.0)
		var ang: float = sl["angle"]
		var origin: Vector2 = sl["origin"]
		var length: float = float(sl["length"]) * lerpf(0.05, 1.35, t)
		var alpha := 1.0 if t < 0.3 else 1.0 - (t - 0.3) / 0.7
		var col := Color(0.761, 0.282, 0.227, alpha)
		var tip := origin + Vector2.from_angle(ang) * length
		draw_line(origin, tip, Color(1, 0.86, 0.75, alpha * 0.9), 5.0, true)
		draw_line(origin, tip, col, 3.0, true)
