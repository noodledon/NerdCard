## Title-screen throwable slips. Gravity, bounce, grab — same loop as
## nerdicard-table-v3.html toss().
extends Control

var _items: Array[Dictionary] = []
var _held: int = -1
var _last_mouse := Vector2.ZERO
var _last_ms := 0.0


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_boot_slips()
	set_process(true)


func _boot_slips() -> void:
	if not _items.is_empty():
		return
	for child in get_children():
		var slip := child as Control
		if slip == null:
			continue
		slip.mouse_filter = Control.MOUSE_FILTER_STOP
		if not slip.gui_input.is_connected(_on_slip_input):
			slip.gui_input.connect(_on_slip_input.bind(slip))
		_items.append({
			"n": slip,
			"x": slip.position.x,
			"y": slip.position.y,
			"vx": 0.0,
			"vy": 0.0,
			"a": slip.rotation,
			"va": 0.0,
			"drag": false,
		})


func _on_slip_input(event: InputEvent, slip: Control) -> void:
	var idx := _index_of(slip)
	if idx < 0:
		return
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index != MOUSE_BUTTON_LEFT:
			return
		if mb.pressed:
			_held = idx
			_items[idx]["drag"] = true
			_items[idx]["vx"] = 0.0
			_items[idx]["vy"] = 0.0
			_items[idx]["va"] = 0.0
			_last_mouse = get_global_mouse_position()
			_last_ms = Time.get_ticks_msec()
			slip.z_index = 99
		else:
			if _held == idx:
				_items[idx]["drag"] = false
				_held = -1


func _index_of(slip: Control) -> int:
	for i in _items.size():
		if _items[i]["n"] == slip:
			return i
	return -1


func _process(delta: float) -> void:
	var dt := clampf(delta / (1.0 / 60.0), 0.0, 2.2)
	var W := size.x
	var H := size.y
	if W < 8.0:
		return
	var mouse := get_global_mouse_position()
	var now := float(Time.get_ticks_msec())
	for i in _items.size():
		var it: Dictionary = _items[i]
		var slip: Control = it["n"]
		if slip == null or not is_instance_valid(slip):
			continue
		if bool(it["drag"]) and i == _held:
			var step := maxf(8.0, now - _last_ms)
			var gpos := mouse
			var local := gpos - global_position
			it["vx"] = (gpos.x - _last_mouse.x) / step * 16.0
			it["vy"] = (gpos.y - _last_mouse.y) / step * 16.0
			it["va"] = float(it["vx"]) * 0.0018
			it["x"] = local.x - slip.size.x * 0.5
			it["y"] = local.y - slip.size.y * 0.5
			_last_mouse = gpos
			_last_ms = now
		else:
			it["vy"] = float(it["vy"]) + 0.42 * dt
			it["x"] = float(it["x"]) + float(it["vx"]) * dt
			it["y"] = float(it["y"]) + float(it["vy"]) * dt
			it["a"] = float(it["a"]) + float(it["va"]) * dt
			it["va"] = float(it["va"]) * 0.989
			var floor_y := H - 150.0
			if float(it["y"]) > floor_y:
				it["y"] = floor_y
				it["vy"] = float(it["vy"]) * -0.5
				it["vx"] = float(it["vx"]) * 0.93
				it["va"] = float(it["va"]) * 0.8
				if absf(float(it["vy"])) < 1.1:
					it["vy"] = 0.0
			if float(it["y"]) < 6.0:
				it["y"] = 6.0
				it["vy"] = absf(float(it["vy"])) * 0.45
			if float(it["x"]) < 4.0:
				it["x"] = 4.0
				it["vx"] = absf(float(it["vx"])) * 0.7
			if float(it["x"]) > W - 108.0:
				it["x"] = W - 108.0
				it["vx"] = -absf(float(it["vx"])) * 0.7
		slip.position = Vector2(float(it["x"]), float(it["y"]))
		slip.rotation = float(it["a"])
		_items[i] = it
