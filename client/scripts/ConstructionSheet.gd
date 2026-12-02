## Reading Room construction overlay — nerdicard-table-v3.html #construction.
## Full-felt scrim + cream sheet, large italic expression, token chips.
extends Control

signal submitted(board_id: String, expression: String)

const TOKENS: PackedStringArray = ["x", "y", "+", "\u2212", "\u00d7", "^2", "^3", "2", "3", "5", "(", ")", "⌫"]

var board_id: String = ""
var _domain := "poly"
var _token_sig := ""
var _scrim: ColorRect
var _sheet: PanelContainer
var _col: VBoxContainer
var _tag: Label
var _title: Label
var _sub: Label
var _expr: LineEdit
var _tokens: FlowContainer
var _msg: Label
var _clear: Button
var _submit: Button
var _shown := false


func _ready() -> void:
	set_anchors_preset(Control.PRESET_FULL_RECT)
	grow_horizontal = Control.GROW_DIRECTION_BOTH
	grow_vertical = Control.GROW_DIRECTION_BOTH
	mouse_filter = Control.MOUSE_FILTER_STOP
	# Hand cards sit at z 20 and up. The scrim has to cover them.
	z_index = 90
	visible = false
	_build()
	resized.connect(_fit)
	call_deferred("_fit")


func _fit() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	if _scrim:
		_scrim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var host := get_node_or_null("ConsHost") as Control
	if host:
		host.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		host.grow_horizontal = Control.GROW_DIRECTION_BOTH
		host.grow_vertical = Control.GROW_DIRECTION_BOTH


func _build() -> void:
	_scrim = ColorRect.new()
	_scrim.name = "ConsScrim"
	_scrim.set_anchors_preset(Control.PRESET_FULL_RECT)
	_scrim.mouse_filter = Control.MOUSE_FILTER_STOP
	_scrim.color = Color(1, 1, 1, 1)
	_scrim.material = ReadingRoom.scrim_material()
	add_child(_scrim)

	var host := CenterContainer.new()
	host.name = "ConsHost"
	host.set_anchors_preset(Control.PRESET_FULL_RECT)
	host.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(host)

	_sheet = PanelContainer.new()
	_sheet.name = "ConsSheet"
	# HTML .sheet is width:min(740px, 92vw) and only as tall as its content.
	_sheet.custom_minimum_size = Vector2(740, 0)
	_sheet.mouse_filter = Control.MOUSE_FILTER_STOP
	host.add_child(_sheet)

	_col = VBoxContainer.new()
	_col.name = "ConsCol"
	_col.add_theme_constant_override("separation", 0)
	_col.alignment = BoxContainer.ALIGNMENT_BEGIN
	_sheet.add_child(_col)
	ReadingRoom.dress_sheet(_sheet, 4.0)
	# Stylebox margins would shrink PaperStock and leave a flat band.
	# HTML padding is inside the cream: 32px 36px 28px.
	var panel_sb := _sheet.get_theme_stylebox("panel") as StyleBoxFlat
	if panel_sb:
		panel_sb.content_margin_left = 0
		panel_sb.content_margin_right = 0
		panel_sb.content_margin_top = 0
		panel_sb.content_margin_bottom = 0
	var inset := MarginContainer.new()
	inset.name = "ConsInset"
	inset.mouse_filter = Control.MOUSE_FILTER_IGNORE
	inset.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	inset.size_flags_vertical = Control.SIZE_EXPAND_FILL
	inset.add_theme_constant_override("margin_left", 36)
	inset.add_theme_constant_override("margin_right", 36)
	inset.add_theme_constant_override("margin_top", 32)
	inset.add_theme_constant_override("margin_bottom", 28)
	_sheet.remove_child(_col)
	_sheet.add_child(inset)
	inset.add_child(_col)

	_tag = _lab("construction phase · 60s", ReadingRoom.mono(), 10, ReadingRoom.INK_3, true)
	_tag.add_theme_constant_override("letter_spacing", 2)
	_gap(10)
	_title = _lab("Build your main function", ReadingRoom.serif_bold(), 28, ReadingRoom.INK, false)
	_gap(7)
	_sub = _lab(
		"Polynomial domain — degree ≤ 5, integer coefficients −5…5. Two or more distinct variables, or an evaluation pays nothing.",
		ReadingRoom.sans(),
		13,
		ReadingRoom.INK_2,
		false
	)
	_sub.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	# .sheet .sub max-width is 58ch, left aligned under the title.
	_sub.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	_sub.custom_minimum_size = Vector2(460, 0)
	_sub.add_theme_constant_override("line_spacing", 5)
	_gap(18)

	_expr = LineEdit.new()
	_expr.name = "ConsExpr"
	_expr.placeholder_text = "x^2 + 3*y"
	_expr.custom_minimum_size = Vector2(0, 68)
	_expr.alignment = HORIZONTAL_ALIGNMENT_CENTER
	_expr.add_theme_font_override("font", ReadingRoom.serif_italic())
	_expr.add_theme_font_override("font_placeholder", ReadingRoom.serif_italic())
	_expr.add_theme_font_size_override("font_size", 36)
	_expr.add_theme_color_override("font_color", ReadingRoom.INK)
	_expr.add_theme_color_override("font_placeholder_color", ReadingRoom.INK_4)
	_expr.add_theme_stylebox_override("normal", ReadingRoom.recess_fill())
	_expr.add_theme_stylebox_override("focus", _focus_recess())
	_expr.text_changed.connect(_on_expr_changed)
	_expr.text_submitted.connect(func(_t: String) -> void: _emit_submit())
	_col.add_child(_expr)
	_gap(14)

	_tokens = HFlowContainer.new()
	_tokens.name = "ConsTokens"
	_tokens.alignment = FlowContainer.ALIGNMENT_BEGIN
	_tokens.add_theme_constant_override("h_separation", 7)
	_tokens.add_theme_constant_override("v_separation", 7)
	_col.add_child(_tokens)
	_fill_tokens(TOKENS)
	_gap(12)

	_msg = _lab("", ReadingRoom.mono(), 12, ReadingRoom.INK_2, false)
	_msg.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	_msg.custom_minimum_size = Vector2(0, 18)
	_gap(18)

	var actions := HBoxContainer.new()
	actions.alignment = BoxContainer.ALIGNMENT_END
	actions.add_theme_constant_override("separation", 10)
	_col.add_child(actions)
	_clear = Button.new()
	_clear.text = "CLEAR"
	_clear.focus_mode = Control.FOCUS_NONE
	_style_inkline(_clear)
	_clear.pressed.connect(func() -> void:
		_expr.text = ""
		_on_expr_changed("")
	)
	actions.add_child(_clear)
	_submit = Button.new()
	_submit.text = "SUBMIT FUNCTION"
	_submit.focus_mode = Control.FOCUS_NONE
	_style_paper_btn(_submit)
	_submit.pressed.connect(_emit_submit)
	actions.add_child(_submit)
	var bot := _col.get_node_or_null("SheetPadBot")
	if bot:
		_col.move_child(bot, _col.get_child_count() - 1)


func _domain_spec(domain: String) -> Dictionary:
	match domain:
		"vector":
			return {
				"name": "vector",
				"build": "Vector board — a flat list such as [x, y]. Nested lists belong on a matrix board. Two or more distinct variables, or an evaluation pays nothing.",
				"rebuild": "This board is a vector. Rebuild a flat list such as [x, y].",
				"placeholder": "[x, y]",
				"tokens": PackedStringArray(["[", "x", ",", "y", ",", "z", "]", "1", "0", "⌫"]),
			}
		"matrix":
			return {
				"name": "matrix",
				"build": "Matrix board — a rectangular list of lists, such as [[x, 0], [0, y]], or matrix([1, 0], [0, 1]). A numeric singular matrix can lose the game once it is your last board.",
				"rebuild": "This board is a matrix. Rebuild a rectangular list of lists, such as [[x, 0], [0, y]].",
				"placeholder": "[[x, 0], [0, y]]",
				"tokens": PackedStringArray(["[", "]", ",", "x", "y", "0", "1", "⌫"]),
			}
		"trig":
			return {
				"name": "trigonometric",
				"build": "Trigonometric domain — up to six sine, cosine, or tangent terms, added or multiplied. No sin(cos(x)). Two or more distinct variables, or an evaluation pays nothing.",
				"rebuild": "This board is trigonometric. Rebuild with sin, cos, or tan — no nested trig.",
				"placeholder": "sin(x) + cos(y)",
				"tokens": PackedStringArray(["sin(", "cos(", "tan(", "x", "y", "+", "*", "(", ")", "⌫"]),
			}
		"exp":
			return {
				"name": "exponential",
				"build": "Exponential domain — exp, ln, log, combined by + * or /. A log raised to a power counts as two terms. Two or more distinct variables, or an evaluation pays nothing.",
				"rebuild": "This board is exponential. Rebuild with exp, ln, or log.",
				"placeholder": "exp(x) + ln(y)",
				"tokens": PackedStringArray(["exp(", "ln(", "log(", "x", "y", "+", "*", "(", ")", "⌫"]),
			}
		"log":
			return {
				"name": "logarithmic",
				"build": "Logarithmic domain — ln, log, and exp, up to ten terms. A log raised to a power counts as two terms. Two or more distinct variables, or an evaluation pays nothing.",
				"rebuild": "This board is logarithmic. Rebuild with ln, log, or exp.",
				"placeholder": "ln(x) + log(y)",
				"tokens": PackedStringArray(["ln(", "log(", "exp(", "x", "y", "+", "/", "(", ")", "⌫"]),
			}
		"rational":
			return {
				"name": "rational",
				"build": "Rational domain — a fraction of polynomials, each of degree ≤ 5. Example: (x + 1) / (y + 2). Two or more distinct variables, or an evaluation pays nothing.",
				"rebuild": "This board is rational. Rebuild a fraction of polynomials, degree ≤ 5.",
				"placeholder": "(x + 1) / (y + 2)",
				"tokens": PackedStringArray(["x", "y", "+", "\u2212", "/", "^2", "(", ")", "1", "2", "⌫"]),
			}
		_:
			return {
				"name": "polynomial",
				"build": "Polynomial domain — degree ≤ 5, integer coefficients −5…5. Two or more distinct variables, or an evaluation pays nothing.",
				"rebuild": "The evaluation left this board blank. Polynomial again — degree ≤ 5, integer coefficients −5…5.",
				"placeholder": "x^2 + 3*y",
				"tokens": TOKENS,
			}


func _fill_tokens(tokens: PackedStringArray) -> void:
	var sig := "|".join(tokens)
	if sig == _token_sig:
		return
	_token_sig = sig
	for child in _tokens.get_children():
		_tokens.remove_child(child)
		child.queue_free()
	for t in tokens:
		var tok := _token_button(t)
		# Default Button flags are SIZE_FILL. FlowContainer then stretches the
		# last chip (⌫) across the leftover row, which is the empty middle band.
		tok.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		tok.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		_tokens.add_child(tok)
		var wrap := ReadingRoom.wrap_for_lift(tok)
		var need := tok.get_combined_minimum_size()
		need.x = maxf(40.0, need.x)
		need.y = maxf(34.0, need.y)
		if wrap != null:
			wrap.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
			wrap.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			wrap.custom_minimum_size = need
		tok.custom_minimum_size = need
		tok.size = need


func show_sheet(id: String, rebuild: bool, seconds: int, domain: String = "poly", extra_tokens: PackedStringArray = PackedStringArray()) -> void:
	var next_domain := domain.to_lower() if domain != "" else "poly"
	var switched := id != board_id or next_domain != _domain
	board_id = id
	_domain = next_domain
	var spec := _domain_spec(next_domain)
	_tag.text = "construction phase · %ds" % maxi(0, seconds)
	if next_domain == "poly":
		_title.text = "Rebuild board A" if rebuild else "Build your main function"
	else:
		_title.text = "%s the %s board" % ["Rebuild" if rebuild else "Build", String(spec["name"])]
	_sub.text = String(spec["rebuild"] if rebuild else spec["build"])
	_expr.placeholder_text = String(spec["placeholder"])
	var tokens: PackedStringArray = spec["tokens"] as PackedStringArray
	for extra in extra_tokens:
		if extra == "":
			continue
		var seen := false
		for existing in tokens:
			if existing == extra:
				seen = true
				break
		if not seen:
			tokens.append(extra)
	_fill_tokens(tokens)
	var opening := not visible
	visible = true
	if opening or not _shown or switched:
		_expr.text = ""
		_on_expr_changed("")
		ReadingRoom.sheet_in(_sheet)
		ReadingRoom.paper_land(_sheet)
		_shown = true


func hide_sheet() -> void:
	visible = false
	_shown = false
	board_id = ""


func set_seconds(seconds: int) -> void:
	if _tag:
		_tag.text = "construction phase · %ds" % maxi(0, seconds)


func _token_button(t: String) -> Button:
	var b := Button.new()
	b.text = t
	b.focus_mode = Control.FOCUS_NONE
	b.custom_minimum_size = Vector2(40, 34)
	# HTML .tok.op is only + − × ( ) and the backspace. ^2 and ^3 stay italic.
	var op := t in ["+", "\u2212", "\u00d7", "(", ")", "⌫"]
	b.add_theme_font_override("font", ReadingRoom.mono() if op else ReadingRoom.serif_italic())
	b.add_theme_font_size_override("font_size", 13 if op else 17)
	b.add_theme_color_override("font_color", ReadingRoom.INK_2 if op else ReadingRoom.INK)
	b.add_theme_stylebox_override("normal", ReadingRoom.token_fill(op))
	var hover := ReadingRoom.token_fill(op)
	hover.bg_color = Color(0.878, 0.831, 0.729)
	hover.border_color = ReadingRoom.RED
	b.add_theme_stylebox_override("hover", hover)
	b.add_theme_stylebox_override("pressed", hover)
	b.mouse_entered.connect(func() -> void:
		ReadingRoom.lift_y(b, -2.0, 0.14)
	)
	b.mouse_exited.connect(func() -> void:
		ReadingRoom.lift_y(b, 0.0, 0.14)
	)
	b.pressed.connect(func() -> void: _apply_token(t))
	return b


func _apply_token(t: String) -> void:
	if t == "⌫":
		var s := _expr.text
		_expr.text = s.substr(0, maxi(0, s.length() - 1))
	elif t == ",":
		_expr.text += ", "
	elif t in ["+", "\u2212", "\u00d7", "/"]:
		var mapped := t
		if t == "\u2212":
			mapped = "-"
		elif t == "\u00d7":
			mapped = "*"
		_expr.text += " %s " % mapped
	else:
		_expr.text += t
	_on_expr_changed(_expr.text)
	_expr.caret_column = _expr.text.length()


func _on_expr_changed(raw: String) -> void:
	var trimmed := raw.strip_edges()
	if trimmed.is_empty():
		_msg.text = ""
		_msg.add_theme_color_override("font_color", ReadingRoom.INK_2)
		return
	var vars: Dictionary = {}
	for ch in trimmed.to_lower():
		if ch in ["x", "y", "z"]:
			vars[ch] = true
	var n := vars.size()
	if n < 2:
		_msg.add_theme_color_override("font_color", ReadingRoom.RED)
		_msg.text = "%d variable%s — an evaluation scores zero below two." % [n, "" if n == 1 else "s"]
	else:
		var keys: Array = vars.keys()
		keys.sort()
		_msg.add_theme_color_override("font_color", Color(0.239, 0.420, 0.263))
		if _domain == "poly" or _domain == "rational":
			_msg.text = "valid polynomial · %d variables (%s) · evaluation-ready" % [n, ", ".join(keys)]
		else:
			_msg.text = "valid %s · %d variables (%s) · evaluation-ready" % [String(_domain_spec(_domain)["name"]), n, ", ".join(keys)]


func _emit_submit() -> void:
	var expr := _expr.text.strip_edges()
	if expr.is_empty() or board_id == "":
		return
	submitted.emit(board_id, expr)


func _lab(text: String, font: Font, size: int, color: Color, upper: bool) -> Label:
	var lab := Label.new()
	lab.text = text
	lab.uppercase = upper
	ReadingRoom.apply_label(lab, font, size, color)
	_col.add_child(lab)
	return lab


func _gap(px: float) -> void:
	var gap := Control.new()
	gap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	gap.custom_minimum_size = Vector2(0, px)
	_col.add_child(gap)


func _mono_semibold() -> Font:
	return load("res://fonts/IBMPlexMono-SemiBold.ttf") as Font


func _style_inkline(button: Button) -> void:
	button.add_theme_font_override("font", _mono_semibold())
	button.add_theme_font_size_override("font_size", 11)
	button.add_theme_constant_override("letter_spacing", 1)
	button.add_theme_color_override("font_color", ReadingRoom.INK_2)
	var line := ReadingRoom.ink_button()
	line.border_color = Color(0.725, 0.678, 0.580)
	line.content_margin_left = 22
	line.content_margin_right = 22
	button.add_theme_stylebox_override("normal", line)
	var hover := line.duplicate() as StyleBoxFlat
	hover.bg_color = ReadingRoom.RECESS
	hover.border_color = ReadingRoom.INK_2
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", hover)
	button.add_theme_stylebox_override("focus", line)
	button.custom_minimum_size = Vector2(0, 44)


func _style_paper_btn(button: Button) -> void:
	button.add_theme_font_override("font", _mono_semibold())
	button.add_theme_font_size_override("font_size", 11)
	button.add_theme_constant_override("letter_spacing", 1)
	button.add_theme_color_override("font_color", Color(0.969, 0.937, 0.878))
	var red := ReadingRoom.red_button()
	red.content_margin_left = 22
	red.content_margin_right = 22
	button.add_theme_stylebox_override("normal", red)
	var hover := ReadingRoom.red_button()
	hover.bg_color = ReadingRoom.RED_2
	hover.content_margin_left = 22
	hover.content_margin_right = 22
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", red)
	button.add_theme_stylebox_override("focus", red)
	button.custom_minimum_size = Vector2(0, 44)


func _focus_recess() -> StyleBoxFlat:
	var sb := ReadingRoom.recess_fill()
	sb.border_color = ReadingRoom.RED
	sb.bg_color = Color(0.941, 0.878, 0.839)
	return sb
