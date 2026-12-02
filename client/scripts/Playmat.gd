## Reading Room felt: lantern falloff, 36px drafting grid, vignette, danger.
extends ColorRect

var _pulse := 0.0
var _ring := 0.0
var _tint := ReadingRoom.BRASS
var _tween: Tween
var _danger := false


func _ready() -> void:
	color = ReadingRoom.FELT
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	resized.connect(queue_redraw)


func sting(_tint: Color) -> void:
	# HTML prototype has no floating glow/ring layer on the playmat.
	pass


func set_danger(on: bool) -> void:
	_danger = on
	set_process(on)
	queue_redraw()


func _process(_delta: float) -> void:
	if not _danger:
		return
	_pulse = 0.4 + 0.6 * (0.5 + 0.5 * sin(Time.get_ticks_msec() * 0.0022))
	queue_redraw()


func _set_ring(_value: float) -> void:
	pass


func _draw() -> void:
	var s := size
	if s.x < 8.0 or s.y < 8.0:
		return
	var center := Vector2(s.x * 0.5, -s.y * 0.05)
	# Lantern baked into opaque felt tones (radial-gradient at 50% -10%).
	for i in 12:
		var t := 1.0 - float(i) / 12.0
		var r := maxf(s.x, s.y) * (0.15 + 0.55 * float(i) / 12.0)
		draw_circle(center, r, Color(0.133, 0.110, 0.075, 0.06 * t))
	# Drafting grid, 36px, masked toward the edges.
	var grid := Color(0.106, 0.094, 0.071, 1)
	var step := 36.0
	var x := 0.0
	while x <= s.x:
		var fade := 1.0 - clampf(absf(x - s.x * 0.5) / (s.x * 0.55), 0.0, 1.0)
		draw_line(Vector2(x, 0), Vector2(x, s.y), Color(grid.r, grid.g, grid.b, 0.75 * fade), 1.0)
		x += step
	var y := 0.0
	while y <= s.y:
		var fade_y := 1.0 - clampf(absf(y - s.y * 0.45) / (s.y * 0.62), 0.0, 1.0)
		draw_line(Vector2(0, y), Vector2(s.x, y), Color(grid.r, grid.g, grid.b, 0.75 * fade_y), 1.0)
		y += step
	# Vignette: inset 0 0 240px 70px rgba(0,0,0,.72)
	var shade_steps := 48
	for i in shade_steps:
		var t := float(i) / float(shade_steps - 1)
		var strip := s.y * 0.22 / float(shade_steps) + 1.0
		draw_rect(Rect2(0, strip * float(i), s.x, strip), Color(0, 0, 0, 0.42 * (1.0 - t)))
		var by := s.y - s.y * 0.28 + (s.y * 0.28) * t
		draw_rect(Rect2(0, by, s.x, s.y * 0.28 / float(shade_steps) + 1.0), Color(0, 0, 0, 0.48 * t))
	if _danger:
		for i in 24:
			var a := 0.42 * _pulse * (1.0 - float(i) / 24.0)
			draw_rect(Rect2(0, i * 6, s.x, 6), Color(ReadingRoom.RED.r, ReadingRoom.RED.g, ReadingRoom.RED.b, a * 0.45))
			draw_rect(Rect2(0, s.y - 6 - i * 6, s.x, 6), Color(ReadingRoom.RED.r, ReadingRoom.RED.g, ReadingRoom.RED.b, a * 0.45))
			draw_rect(Rect2(i * 6, 0, 6, s.y), Color(ReadingRoom.RED.r, ReadingRoom.RED.g, ReadingRoom.RED.b, a * 0.30))
			draw_rect(Rect2(s.x - 6 - i * 6, 0, 6, s.y), Color(ReadingRoom.RED.r, ReadingRoom.RED.g, ReadingRoom.RED.b, a * 0.30))
