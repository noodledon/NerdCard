## Client-only ink-beat: old/new expression crossfade + a brief paper highlight.
## Fail closed — a newer rewrite mid-beat snaps to the latest text (no queue).
## Optional univariate watermark: parse/plot errors draw nothing extra.
class_name InkBeat
extends Control

const BEAT_S := 0.72
const HIGHLIGHT_PEAK := 0.58
var _host: Label
var _paper: Control
var _ghost: Label
var _tween: Tween
var _gen := 0
var _playing := false
var _shown := ""
var _curve: PackedVector2Array = PackedVector2Array()
var _highlight := 0.0
var _need_plot := false


func attach(host: Label, paper: Control) -> void:
	_host = host
	_paper = paper
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	show_behind_parent = true
	set_anchors_preset(Control.PRESET_FULL_RECT)
	offset_left = 0.0
	offset_top = 0.0
	offset_right = 0.0
	offset_bottom = 0.0
	if get_parent() != host:
		host.add_child(self)
		host.move_child(self, 0)
	name = "InkBeat"
	if not resized.is_connected(_on_resized):
		resized.connect(_on_resized)
	if _ghost == null:
		_ghost = Label.new()
		_ghost.name = "InkGhost"
		_ghost.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_ghost.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		_ghost.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		_ghost.clip_text = true
		_ghost.visible = false
		_ghost.set_anchors_preset(Control.PRESET_FULL_RECT)
		_ghost.offset_left = 0.0
		_ghost.offset_top = 0.0
		_ghost.offset_right = 0.0
		_ghost.offset_bottom = 0.0
		host.add_child(_ghost)


func is_playing() -> bool:
	return _playing


func sync(prev_text: String, new_text: String) -> void:
	var rewrite := is_live_formula(prev_text) and is_live_formula(new_text) and prev_text != new_text
	if rewrite:
		if _playing:
			snap(new_text)
		else:
			play(prev_text, new_text)
		return
	if _playing and new_text != _shown:
		snap(new_text)
		return
	if not _playing and (new_text != _shown or _need_plot):
		snap(new_text)


func play(old_text: String, new_text: String) -> void:
	if _host == null or not is_inside_tree():
		snap(new_text)
		return
	_kill_tween()
	_gen += 1
	var gen := _gen
	_playing = true
	_shown = new_text
	_host.text = new_text
	_host.modulate.a = 0.0
	_host.pivot_offset = _host.size * 0.5
	_host.scale = Vector2(0.985, 1.04)
	_style_ghost(old_text)
	_ghost.visible = true
	_ghost.modulate.a = 1.0
	_rebuild_curve(new_text)
	_set_highlight(0.0)
	_tween = create_tween()
	_tween.set_parallel(true)
	_tween.tween_property(_host, "modulate:a", 1.0, 0.40)
	_tween.tween_property(_host, "scale", Vector2.ONE, 0.45)
	_tween.tween_property(_ghost, "modulate:a", 0.0, 0.48)
	_tween.tween_method(_highlight_over_beat, 0.0, 1.0, BEAT_S)
	_tween.chain()
	_tween.set_parallel(false)
	_tween.tween_callback(_finish.bind(gen))


func snap(new_text: String) -> void:
	_gen += 1
	_playing = false
	_shown = new_text
	_kill_tween()
	if _host != null:
		_host.modulate.a = 1.0
		_host.scale = Vector2.ONE
	if _ghost != null:
		_ghost.visible = false
		_ghost.modulate.a = 0.0
	_set_highlight(0.0)
	_rebuild_curve(new_text)


func clear() -> void:
	_gen += 1
	_playing = false
	_shown = ""
	_kill_tween()
	if _host != null:
		_host.modulate.a = 1.0
		_host.scale = Vector2.ONE
	if _ghost != null:
		_ghost.visible = false
	_curve = PackedVector2Array()
	_set_highlight(0.0)
	queue_redraw()


static func is_live_formula(text: String) -> bool:
	var t := text.strip_edges()
	if t == "" or t == "(empty)" or t == "DESTROYED" or t == "EVALUATED":
		return false
	return true


func _finish(gen: int) -> void:
	if gen != _gen:
		return
	_playing = false
	if _ghost != null:
		_ghost.visible = false
		_ghost.modulate.a = 0.0
	if _host != null:
		_host.modulate.a = 1.0
		_host.scale = Vector2.ONE
	_set_highlight(0.0)


func _kill_tween() -> void:
	if _tween != null and _tween.is_valid():
		_tween.kill()
	_tween = null


func _style_ghost(old_text: String) -> void:
	if _ghost == null or _host == null:
		return
	_ghost.text = old_text
	var font := _host.get_theme_font("font")
	if font != null:
		_ghost.add_theme_font_override("font", font)
	_ghost.add_theme_font_size_override("font_size", _host.get_theme_font_size("font_size"))
	_ghost.add_theme_color_override("font_color", _host.get_theme_color("font_color"))


func _highlight_over_beat(t: float) -> void:
	var peak_at := 0.22
	var u := clampf(t, 0.0, 1.0)
	var env := u / peak_at if u < peak_at else 1.0 - (u - peak_at) / (1.0 - peak_at)
	_set_highlight(HIGHLIGHT_PEAK * clampf(env, 0.0, 1.0))


func _set_highlight(amount: float) -> void:
	_highlight = amount
	if _paper != null and is_instance_valid(_paper):
		_paper.set_meta("ink_glow", amount)
		_paper.queue_redraw()
	queue_redraw()


func _on_resized() -> void:
	if _shown != "":
		_rebuild_curve(_shown)


func _rebuild_curve(expr: String) -> void:
	_curve = PackedVector2Array()
	_need_plot = false
	if not is_live_formula(expr):
		queue_redraw()
		return
	var w := size.x
	var h := size.y
	if w < 24.0 or h < 18.0:
		_need_plot = true
		queue_redraw()
		return
	var ast: Variant = _try_parse(expr)
	if ast == null:
		queue_redraw()
		return
	var n := 48
	var x0 := -2.2
	var x1 := 2.2
	var xs: PackedFloat32Array = PackedFloat32Array()
	var ys: PackedFloat32Array = PackedFloat32Array()
	for k in n:
		var x := lerpf(x0, x1, float(k) / float(n - 1))
		var y := _eval_ast(ast, x)
		if not is_finite(y) or absf(y) > 1.0e4:
			_curve = PackedVector2Array()
			queue_redraw()
			return
		xs.append(x)
		ys.append(y)
	var lo := ys[0]
	var hi := ys[0]
	for y in ys:
		lo = minf(lo, y)
		hi = maxf(hi, y)
	if is_equal_approx(lo, hi):
		lo -= 1.0
		hi += 1.0
	var pad_x := 10.0
	var pad_y := 12.0
	var span := hi - lo
	for k in xs.size():
		var px := pad_x + (xs[k] - x0) / (x1 - x0) * (w - pad_x * 2.0)
		var py := pad_y + (1.0 - (ys[k] - lo) / span) * (h - pad_y * 2.0)
		_curve.append(Vector2(px, py))
	queue_redraw()


func _draw() -> void:
	if _highlight > 0.02:
		var wash := Color(ReadingRoom.BRASS.r, ReadingRoom.BRASS.g, ReadingRoom.BRASS.b, _highlight * 0.14)
		draw_rect(Rect2(Vector2.ZERO, size), wash, true)
	if _curve.size() < 2:
		return
	var ink := Color(ReadingRoom.INK.r, ReadingRoom.INK.g, ReadingRoom.INK.b, 0.16)
	draw_polyline(_curve, ink, 1.7, true)


func _try_parse(expr: String) -> Variant:
	var cleaned := expr.strip_edges()
	if cleaned.length() > 160:
		return null
	if cleaned.contains("matrix") or cleaned.contains("vector") or cleaned.contains("[") or cleaned.contains(",") or cleaned.contains("="):
		return null
	var parser := _ExprParser.new()
	parser.src = cleaned
	var ast: Variant = parser.parse()
	if parser.failed or parser.axis == "" or parser.i < parser.src.length():
		return null
	return ast


func _eval_ast(node: Variant, x: float) -> float:
	if typeof(node) != TYPE_ARRAY:
		return NAN
	var arr: Array = node
	if arr.is_empty():
		return NAN
	var kind := String(arr[0])
	match kind:
		"num":
			return float(arr[1])
		"var":
			return x
		"neg":
			return -_eval_ast(arr[1], x)
		"+":
			return _eval_ast(arr[1], x) + _eval_ast(arr[2], x)
		"-":
			return _eval_ast(arr[1], x) - _eval_ast(arr[2], x)
		"*":
			return _eval_ast(arr[1], x) * _eval_ast(arr[2], x)
		"/":
			var den := _eval_ast(arr[2], x)
			if is_zero_approx(den):
				return NAN
			return _eval_ast(arr[1], x) / den
		"^":
			return pow(_eval_ast(arr[1], x), _eval_ast(arr[2], x))
		"call":
			var fn := String(arr[1])
			var arg := _eval_ast(arr[2], x)
			match fn:
				"sin":
					return sin(arg)
				"cos":
					return cos(arg)
				"tan":
					return tan(arg)
				"exp":
					return exp(arg)
				"ln", "log":
					if arg <= 0.0:
						return NAN
					return log(arg)
				"sqrt":
					if arg < 0.0:
						return NAN
					return sqrt(arg)
				"abs":
					return absf(arg)
				_:
					return NAN
		_:
			return NAN


class _ExprParser:
	var FUNCS := {
		"sin": true, "cos": true, "tan": true, "exp": true,
		"ln": true, "log": true, "sqrt": true, "abs": true,
	}
	var CONSTS := {"pi": true, "e": true}
	var src := ""
	var i := 0
	var axis := ""
	var failed := false

	func parse() -> Variant:
		var node: Variant = parse_add()
		_skip()
		if failed or i < src.length():
			failed = true
			return null
		return node

	func parse_add() -> Variant:
		var left: Variant = parse_mul()
		while not failed:
			_skip()
			if _eat("+"):
				left = ["+", left, parse_mul()]
			elif _eat("-"):
				left = ["-", left, parse_mul()]
			else:
				break
		return left

	func parse_mul() -> Variant:
		var left: Variant = parse_pow()
		while not failed:
			_skip()
			if _eat("*") or _eat("×"):
				left = ["*", left, parse_pow()]
			elif _eat("/"):
				left = ["/", left, parse_pow()]
			elif _implies_mul():
				left = ["*", left, parse_pow()]
			else:
				break
		return left

	func parse_pow() -> Variant:
		var left: Variant = parse_unary()
		_skip()
		if _eat("**") or _eat("^"):
			left = ["^", left, parse_pow()]
		return left

	func parse_unary() -> Variant:
		_skip()
		if _eat("-"):
			return ["neg", parse_unary()]
		if _eat("+"):
			return parse_unary()
		return parse_primary()

	func parse_primary() -> Variant:
		_skip()
		if failed or i >= src.length():
			failed = true
			return null
		if _eat("("):
			var inner: Variant = parse_add()
			_skip()
			if not _eat(")"):
				failed = true
				return null
			return inner
		var c := _ch()
		if c >= "0" and c <= "9" or c == ".":
			return ["num", _number()]
		if _is_ident_start(c):
			var ident := _ident()
			_skip()
			if FUNCS.has(ident):
				if not _eat("("):
					failed = true
					return null
				var arg: Variant = parse_add()
				_skip()
				if not _eat(")"):
					failed = true
					return null
				return ["call", ident, arg]
			if CONSTS.has(ident):
				return ["num", PI if ident == "pi" else 2.718281828459]
			if axis == "":
				axis = ident
			elif ident != axis:
				failed = true
				return null
			return ["var"]
		failed = true
		return null

	func _implies_mul() -> bool:
		if i >= src.length():
			return false
		var c := _ch()
		return c == "(" or (c >= "0" and c <= "9") or c == "." or _is_ident_start(c)

	func _number() -> float:
		var start := i
		while i < src.length() and ((_ch() >= "0" and _ch() <= "9") or _ch() == "."):
			i += 1
		var token := src.substr(start, i - start)
		if not token.is_valid_float():
			failed = true
			return 0.0
		return token.to_float()

	func _ident() -> String:
		var start := i
		while i < src.length() and (_is_ident_start(_ch()) or (_ch() >= "0" and _ch() <= "9")):
			i += 1
		return src.substr(start, i - start)

	func _eat(token: String) -> bool:
		_skip()
		if src.substr(i, token.length()) == token:
			i += token.length()
			return true
		return false

	func _skip() -> void:
		while i < src.length() and src[i] == " ":
			i += 1

	func _ch() -> String:
		return src.substr(i, 1)

	func _is_ident_start(c: String) -> bool:
		var o := c.unicode_at(0)
		return (o >= 65 and o <= 90) or (o >= 97 and o <= 122)
