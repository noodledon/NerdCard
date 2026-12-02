## 40px countdown ring. Brass arc, crimson under 6 seconds.
extends Control
class_name ClockRing

var _left := 0.0
var _total := 1.0
var _label: Label


var _pulse_t := 0.0


func _ready() -> void:
	custom_minimum_size = Vector2(40, 40)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	pivot_offset = Vector2(20, 20)
	if _label == null:
		_label = Label.new()
		_label.name = "ClockVal"
		_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		_label.set_anchors_preset(Control.PRESET_FULL_RECT)
		_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
		add_child(_label)
	_paint_label()
	resized.connect(queue_redraw)


func set_seconds(left: float, total: float) -> void:
	var next_total := maxf(0.001, total)
	var budget_changed := absf(next_total - _total) > 0.5 and _total > 0.05
	_left = maxf(0.0, left)
	_total = next_total
	_paint_label()
	queue_redraw()
	set_process(_left <= 6.0 and _left > 0.0)
	if budget_changed:
		_bump()
	elif _left > 6.0:
		scale = Vector2.ONE


func _bump() -> void:
	pivot_offset = size * 0.5
	if pivot_offset == Vector2.ZERO:
		pivot_offset = Vector2(20, 20)
	scale = Vector2(0.82, 0.82)
	var tw := create_tween()
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(self, "scale", Vector2(1.12, 1.12), 0.14)
	tw.tween_property(self, "scale", Vector2.ONE, 0.12)


func _process(delta: float) -> void:
	if _left > 6.0:
		scale = Vector2.ONE
		return
	_pulse_t += delta
	var s := 1.0 + 0.08 * (0.5 + 0.5 * sin(_pulse_t * TAU))
	scale = Vector2(s, s)


func _paint_label() -> void:
	if _label == null:
		return
	_label.text = str(ceili(_left))
	var low := _left <= 6.0
	ReadingRoom.apply_label(
		_label,
		ReadingRoom.mono(),
		13,
		ReadingRoom.RED_2 if low else ReadingRoom.CHALK_2
	)


func _draw() -> void:
	var r := minf(size.x, size.y) * 0.5 - 3.0
	if r < 4.0:
		r = 17.0
	var c := size * 0.5
	if c.x < 1.0:
		c = Vector2(20, 20)
	var track := Color(ReadingRoom.CHALK.r, ReadingRoom.CHALK.g, ReadingRoom.CHALK.b, 0.13)
	draw_arc(c, r, 0.0, TAU, 48, track, 2.0, true)
	var ratio := clampf(_left / _total, 0.0, 1.0)
	if ratio <= 0.0:
		return
	var col := ReadingRoom.RED_2 if _left <= 6.0 else ReadingRoom.BRASS
	var start := -PI / 2.0
	draw_arc(c, r, start, start + TAU * ratio, 48, col, 2.0, true)
