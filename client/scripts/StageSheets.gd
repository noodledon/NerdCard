## Reading Room staging tray, anchor sheet, and evaluation cinema.
## Layout and motion follow nerdicard-table-v3.html. The host sends intents.
extends Control

signal tray_confirmed
signal tray_cancelled
signal anchor_chosen(card_id: String)
signal anchors_closed
signal cinema_closed

var _tray: PanelContainer
var _kind: Label
var _title: Label
var _desc: Label
var _note: Label
var _choice_row: HFlowContainer
var _selected_choice := ""
var _confirm: Button
var _cancel: Button
var _tray_open := false

var _anchor_scrim: ColorRect
var _anchor_row: HBoxContainer
var _anchor_sub: Label
var _anchor_go: Button
var _anchor_id := ""

var _cine_scrim: ColorRect
var _cine_tag: Label
var _cine_title: Label
var _cine_sub: Label
var _cine_rows: HBoxContainer
var _cine_verdict: Label
var _cine_timer: Timer
var _cine_hold: Timer
var _cine_value: Label
var _cine_steps: Label
var _cine_value_text := ""
var _cine_verdict_text := ""
var _cine_win := false
var _cine_panels: Array = []
var _cine_duel := false
var _cine_locked := false


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_preset(Control.PRESET_FULL_RECT)
	# Above the hand (z 20 and up) so the scrim covers the rail.
	z_index = 90
	_build_tray()
	_build_anchors()
	_build_cinema()


func open_tray(kind: String, title: String, desc: String, note: String, confirm: String, enabled: bool) -> void:
	_clear_choice_buttons()
	_selected_choice = ""
	_kind.text = kind
	_title.text = title
	_desc.text = desc
	_note.text = note
	_confirm.text = confirm
	_confirm.disabled = not enabled
	_paint_confirm()
	if _tray_open:
		return
	_tray_open = true
	_tray.visible = true
	_tray.modulate.a = 0.0
	_tray.position = Vector2(0, 26)
	_tray.pivot_offset = Vector2(360, 0)
	_tray.scale = Vector2(0.98, 0.98)
	var tw := create_tween()
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(_tray, "modulate:a", 1.0, 0.22)
	tw.parallel().tween_property(_tray, "position:y", 0.0, 0.34)
	tw.parallel().tween_property(_tray, "scale", Vector2.ONE, 0.4)


func close_tray() -> void:
	# Buttons go away with the tray. The selected id stays until the next
	# open so the confirm handler can still read tray_choice().
	_clear_choice_buttons()
	if not _tray_open:
		_tray.visible = false
		return
	_tray_open = false
	var tw := create_tween()
	tw.tween_property(_tray, "modulate:a", 0.0, 0.16)
	tw.parallel().tween_property(_tray, "position:y", 18.0, 0.16)
	tw.tween_callback(func() -> void:
		if not _tray_open and is_instance_valid(_tray):
			_tray.visible = false
	)


func open_anchors(cards: Array, subtitle: String, confirm := "Evaluate") -> void:
	_fit_scrim(_anchor_scrim)
	close_tray()
	_anchor_id = ""
	_anchor_sub.text = subtitle
	_anchor_go.text = confirm
	_anchor_go.disabled = true
	_paint_anchor_go()
	for child in _anchor_row.get_children():
		_anchor_row.remove_child(child)
		child.queue_free()
	var i := 0
	for card in cards:
		if typeof(card) != TYPE_DICTIONARY:
			continue
		var button := _anchor_card(card)
		button.modulate.a = 0.0
		_anchor_row.add_child(button)
		var tw := button.create_tween()
		tw.tween_interval(0.04 * float(i))
		tw.tween_property(button, "modulate:a", 1.0, 0.2)
		i += 1
	_anchor_scrim.visible = true
	_anchor_scrim.modulate.a = 0.0
	var fade := create_tween()
	fade.tween_property(_anchor_scrim, "modulate:a", 1.0, 0.24)
	var sheet := _anchor_scrim.get_node_or_null("Center/Sheet") as Control
	ReadingRoom.sheet_in(sheet)


func close_anchors() -> void:
	var was := _anchor_scrim.visible
	_anchor_scrim.visible = false
	_anchor_id = ""
	if was:
		anchors_closed.emit()


func open_cinema(tag: String, title: String, sub: String, value_text: String, verdict: String, win: bool, lines: Array = [], expr := "") -> void:
	var shown := expr if expr != "" else sub
	_open_columns(tag, title, sub, [{
		"who": "your board",
		"expr": shown,
		"value": "…",
		"lines": lines,
	}], value_text, verdict, win, false)


## Two-column showdown. Each side is {who, expr, value, lines}.
## Values stay as given until settle_cinema fills the verdict.
func open_duel(tag: String, title: String, sub: String, left: Dictionary, right: Dictionary) -> void:
	_open_columns(tag, title, sub, [left, right], "", "", false, true)


func cinema_open() -> bool:
	return _cine_scrim != null and _cine_scrim.visible


## Fill the verdict once the snapshot names the winner, the penalty, or the wipe.
func settle_cinema(verdict: String, win: bool, updates: Array, subtitle := "") -> void:
	_cine_locked = true
	_cine_verdict_text = verdict
	_cine_win = win
	if subtitle != "":
		_cine_sub.text = subtitle
	_paint_verdict()
	for i in mini(updates.size(), _cine_panels.size()):
		var spec: Dictionary = updates[i]
		var slot: Dictionary = _cine_panels[i]
		var value := slot.get("value") as Label
		if value != null and is_instance_valid(value):
			value.text = String(spec.get("value", value.text))
			value.modulate.a = 1.0
		_tone_column(slot.get("panel") as PanelContainer, String(spec.get("tone", "")))
	_arm_hold(1.8)


func close_cinema() -> void:
	if _cine_timer != null:
		_cine_timer.stop()
	if _cine_hold != null:
		_cine_hold.stop()
	var was := _cine_scrim.visible
	_cine_scrim.visible = false
	_cine_locked = false
	if was:
		cinema_closed.emit()


func _open_columns(tag: String, title: String, sub: String, columns: Array, value_text: String, verdict: String, win: bool, duel: bool) -> void:
	_fit_scrim(_cine_scrim)
	_cine_tag.text = tag
	_cine_title.text = title
	_cine_sub.text = sub
	_cine_verdict.text = ""
	_cine_panels.clear()
	for child in _cine_rows.get_children():
		_cine_rows.remove_child(child)
		child.queue_free()
	for spec in columns:
		if typeof(spec) != TYPE_DICTIONARY:
			continue
		var col := _cine_column(
			String(spec.get("who", "")),
			String(spec.get("expr", "")),
			String(spec.get("value", "…"))
		)
		_cine_rows.add_child(col)
		var lines: Array = spec.get("lines", [])
		_cine_panels.append({
			"panel": col,
			"value": col.find_child("Value", true, false),
			"steps": col.find_child("Steps", true, false),
			"lines": lines,
		})
	var first: Dictionary = _cine_panels[0] if not _cine_panels.is_empty() else {}
	_cine_value = first.get("value") as Label
	_cine_steps = first.get("steps") as Label
	_cine_value_text = value_text
	_cine_verdict_text = verdict
	_cine_win = win
	_cine_duel = duel
	_cine_locked = false
	_cine_scrim.visible = true
	_cine_scrim.modulate.a = 0.0
	var fade := create_tween()
	fade.tween_property(_cine_scrim, "modulate:a", 1.0, 0.24)
	var sheet := _cine_scrim.get_node_or_null("Center/Sheet") as Control
	ReadingRoom.sheet_in(sheet)
	if _cine_timer == null:
		_cine_timer = Timer.new()
		_cine_timer.one_shot = true
		add_child(_cine_timer)
		_cine_timer.timeout.connect(_reveal_cinema)
	_cine_timer.stop()
	_cine_timer.start(0.55)
	if duel:
		_arm_hold(3.6)


func _reveal_cinema() -> void:
	if _cine_locked:
		return
	var value := _cine_value
	if value != null and is_instance_valid(value) and _cine_value_text != "":
		value.text = _cine_value_text
		value.modulate.a = 0.0
		var tw := value.create_tween()
		tw.tween_property(value, "modulate:a", 1.0, 0.28)
	_play_step_lines()
	_paint_verdict()
	_arm_hold(3.6 if _cine_duel else 1.8)


func _play_step_lines() -> void:
	for slot in _cine_panels:
		var steps := slot.get("steps") as Label
		var lines: Array = slot.get("lines", [])
		if steps == null or not is_instance_valid(steps):
			continue
		if lines.is_empty():
			if not _cine_duel:
				steps.text = "scored from the live board"
			continue
		var tw := steps.create_tween()
		var shown := ""
		var first := true
		for line in lines:
			shown = line if shown == "" else "%s\n%s" % [shown, line]
			var snap := shown
			if not first:
				tw.tween_interval(0.32)
			first = false
			tw.tween_callback(_set_steps.bind(steps, snap))


func _set_steps(steps: Label, text: String) -> void:
	if is_instance_valid(steps):
		steps.text = text


func _paint_verdict() -> void:
	if _cine_verdict == null:
		return
	_cine_verdict.text = _cine_verdict_text
	_cine_verdict.add_theme_color_override("font_color", ReadingRoom.BRASS_2 if _cine_win else ReadingRoom.RED)


func _tone_column(panel: PanelContainer, tone: String) -> void:
	if panel == null or not is_instance_valid(panel):
		return
	panel.modulate.a = 0.5 if tone == "lose" else 1.0
	var box := panel.get_theme_stylebox("panel")
	if box == null:
		return
	var next := box.duplicate() as StyleBoxFlat
	if next == null:
		return
	if tone == "win":
		next.bg_color = Color(0.910, 0.835, 0.675)
		next.border_color = ReadingRoom.BRASS_2
	elif tone == "lose":
		next.bg_color = ReadingRoom.RECESS
		next.border_color = Color(0.764, 0.718, 0.620)
	panel.add_theme_stylebox_override("panel", next)


func _arm_hold(seconds: float) -> void:
	if _cine_hold == null:
		_cine_hold = Timer.new()
		_cine_hold.one_shot = true
		add_child(_cine_hold)
		_cine_hold.timeout.connect(func() -> void:
			if _cine_scrim != null and _cine_scrim.visible:
				close_cinema()
		)
	_cine_hold.stop()
	_cine_hold.start(seconds)


func _build_tray() -> void:
	_tray = PanelContainer.new()
	_tray.name = "Tray"
	_tray.visible = false
	_tray.mouse_filter = Control.MOUSE_FILTER_STOP
	_tray.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	_tray.anchor_left = 0.5
	_tray.anchor_right = 0.5
	_tray.anchor_top = 1.0
	_tray.anchor_bottom = 1.0
	_tray.offset_left = -360.0
	_tray.offset_right = 360.0
	_tray.offset_top = -360.0
	_tray.offset_bottom = -216.0
	_tray.grow_horizontal = Control.GROW_DIRECTION_BOTH
	add_child(_tray)
	ReadingRoom.dress_tray(_tray, 3.0)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 16)
	row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_tray.add_child(row)
	var ident := VBoxContainer.new()
	ident.custom_minimum_size = Vector2(158, 0)
	ident.add_theme_constant_override("separation", 6)
	row.add_child(ident)
	_kind = _lab("", ReadingRoom.mono(), 10, ReadingRoom.INK_3, true)
	_title = _lab("", ReadingRoom.serif(), 21, ReadingRoom.INK, false)
	_title.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_desc = _lab("", ReadingRoom.sans(), 12, ReadingRoom.INK_2, false)
	_desc.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	ident.add_child(_kind)
	ident.add_child(_title)
	ident.add_child(_desc)
	var steps := VBoxContainer.new()
	steps.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	steps.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_child(steps)
	_note = _lab("", ReadingRoom.mono(), 12, ReadingRoom.INK_2, false)
	_note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	steps.add_child(_note)
	_choice_row = HFlowContainer.new()
	_choice_row.visible = false
	_choice_row.add_theme_constant_override("h_separation", 6)
	_choice_row.add_theme_constant_override("v_separation", 6)
	steps.add_child(_choice_row)
	var actions := VBoxContainer.new()
	actions.custom_minimum_size = Vector2(132, 0)
	actions.add_theme_constant_override("separation", 8)
	actions.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_child(actions)
	_confirm = Button.new()
	_confirm.text = "Confirm"
	_confirm.focus_mode = Control.FOCUS_NONE
	_confirm.custom_minimum_size = Vector2(132, 40)
	_confirm.pressed.connect(func() -> void:
		if not _confirm.disabled:
			tray_confirmed.emit()
	)
	actions.add_child(_confirm)
	_cancel = Button.new()
	_cancel.text = "Cancel"
	_cancel.focus_mode = Control.FOCUS_NONE
	_cancel.custom_minimum_size = Vector2(132, 36)
	_style_inkline(_cancel)
	_cancel.pressed.connect(func() -> void: tray_cancelled.emit())
	actions.add_child(_cancel)
	_paint_confirm()


## Optional chip row under the tray note. The first id is selected. One
## choice stays selected but the row stays hidden — the confirm handler
## still reads it through tray_choice().
func set_tray_choices(ids: Array, labels: Array) -> void:
	_clear_choice_buttons()
	_selected_choice = ""
	if ids.is_empty():
		return
	for i in ids.size():
		var id := String(ids[i])
		var label := String(labels[i]) if i < labels.size() else id
		var button := Button.new()
		button.text = label
		button.focus_mode = Control.FOCUS_NONE
		button.set_meta("choice_id", id)
		button.custom_minimum_size = Vector2(0, 28)
		button.add_theme_font_override("font", ReadingRoom.mono())
		button.add_theme_font_size_override("font_size", 12)
		button.pressed.connect(_select_choice.bind(id))
		_choice_row.add_child(button)
		if i == 0:
			_selected_choice = id
	_choice_row.visible = ids.size() > 1
	_tray.offset_top = -456.0 if ids.size() > 1 else -360.0
	_paint_choices()


func tray_choice() -> String:
	return _selected_choice


func _select_choice(id: String) -> void:
	_selected_choice = id
	_paint_choices()


func _paint_choices() -> void:
	if _choice_row == null:
		return
	for child in _choice_row.get_children():
		var button := child as Button
		if button == null:
			continue
		var on := String(button.get_meta("choice_id", "")) == _selected_choice
		button.add_theme_color_override("font_color", ReadingRoom.INK if on else ReadingRoom.INK_3)
		button.add_theme_stylebox_override("normal", _choice_style(on))
		button.add_theme_stylebox_override("hover", _choice_style(true))
		button.add_theme_stylebox_override("pressed", _choice_style(true))


func _choice_style(on: bool) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.93, 0.89, 0.82, 1) if on else Color(0, 0, 0, 0)
	sb.border_color = ReadingRoom.RED if on else ReadingRoom.INK_4
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(4)
	sb.content_margin_left = 8
	sb.content_margin_right = 8
	sb.content_margin_top = 3
	sb.content_margin_bottom = 3
	return sb


func _clear_choice_buttons() -> void:
	if _choice_row == null:
		return
	for child in _choice_row.get_children():
		_choice_row.remove_child(child)
		child.queue_free()
	_choice_row.visible = false
	if _tray != null:
		_tray.offset_top = -360.0


func _build_anchors() -> void:
	_anchor_scrim = _scrim("AnchorScrim")
	var sheet := _sheet(_anchor_scrim, 740.0)
	var tag := _lab("variable value card", ReadingRoom.mono(), 10, ReadingRoom.INK_3, true)
	var title := _lab("Pick an anchor", ReadingRoom.serif(), 28, ReadingRoom.INK, false)
	_anchor_sub = _lab("", ReadingRoom.sans(), 13, ReadingRoom.INK_2, false)
	_anchor_sub.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	sheet.add_child(tag)
	sheet.add_child(title)
	sheet.add_child(_anchor_sub)
	_anchor_row = HBoxContainer.new()
	_anchor_row.alignment = BoxContainer.ALIGNMENT_CENTER
	_anchor_row.add_theme_constant_override("separation", 14)
	_anchor_row.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	sheet.add_child(_anchor_row)
	var actions := HBoxContainer.new()
	actions.alignment = BoxContainer.ALIGNMENT_CENTER
	actions.add_theme_constant_override("separation", 10)
	var back := Button.new()
	back.text = "Back"
	back.focus_mode = Control.FOCUS_NONE
	back.custom_minimum_size = Vector2(120, 40)
	_style_inkline(back)
	back.pressed.connect(close_anchors)
	actions.add_child(back)
	_anchor_go = Button.new()
	_anchor_go.text = "Evaluate"
	_anchor_go.focus_mode = Control.FOCUS_NONE
	_anchor_go.custom_minimum_size = Vector2(140, 40)
	_anchor_go.disabled = true
	_anchor_go.pressed.connect(func() -> void:
		if _anchor_id != "":
			anchor_chosen.emit(_anchor_id)
	)
	actions.add_child(_anchor_go)
	sheet.add_child(actions)
	_paint_anchor_go()


func _build_cinema() -> void:
	_cine_scrim = _scrim("CineScrim")
	var sheet := _sheet(_cine_scrim, 720.0)
	_cine_tag = _lab("evaluation", ReadingRoom.mono(), 10, ReadingRoom.INK_3, true)
	_cine_tag.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_cine_title = _lab("Evaluation", ReadingRoom.serif(), 28, ReadingRoom.INK, false)
	_cine_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_cine_sub = _lab("", ReadingRoom.sans(), 13, ReadingRoom.INK_2, false)
	_cine_sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_cine_sub.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_cine_rows = HBoxContainer.new()
	_cine_rows.alignment = BoxContainer.ALIGNMENT_CENTER
	_cine_rows.add_theme_constant_override("separation", 16)
	_cine_verdict = _lab("", ReadingRoom.serif(), 32, ReadingRoom.BRASS_2, false)
	_cine_verdict.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var cont := Button.new()
	cont.text = "Continue"
	cont.focus_mode = Control.FOCUS_NONE
	cont.custom_minimum_size = Vector2(160, 40)
	cont.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_style_red(cont)
	cont.pressed.connect(close_cinema)
	sheet.add_child(_cine_tag)
	sheet.add_child(_cine_title)
	sheet.add_child(_cine_sub)
	sheet.add_child(_cine_rows)
	sheet.add_child(_cine_verdict)
	sheet.add_child(cont)


func _anchor_short(label: String) -> String:
	# HTML: name.replace('Anchor: ', '') so the top line is the value, not the full title.
	var text := label
	var mark := "Anchor:"
	var at := text.find(mark)
	if at >= 0:
		text = text.substr(at + mark.length()).strip_edges()
	return text if text != "" else "anchor"


func _anchor_card(card: Dictionary) -> Control:
	var cid := String(card.get("id", ""))
	var wrap := Control.new()
	wrap.custom_minimum_size = Vector2(104, 150)
	wrap.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	wrap.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var button := Button.new()
	button.focus_mode = Control.FOCUS_NONE
	button.custom_minimum_size = Vector2(104, 142)
	button.position = Vector2(0, 8)
	button.size = Vector2(104, 142)
	button.clip_contents = true
	button.text = ""
	button.mouse_filter = Control.MOUSE_FILTER_STOP
	var box := _paper_chip(false)
	button.add_theme_stylebox_override("normal", box)
	button.add_theme_stylebox_override("hover", _paper_chip(false))
	button.add_theme_stylebox_override("pressed", _paper_chip(false))
	button.add_theme_stylebox_override("focus", box)
	var col := VBoxContainer.new()
	col.set_anchors_preset(Control.PRESET_FULL_RECT)
	col.offset_left = 8.0
	col.offset_top = 10.0
	col.offset_right = -8.0
	col.offset_bottom = -8.0
	col.mouse_filter = Control.MOUSE_FILTER_IGNORE
	col.alignment = BoxContainer.ALIGNMENT_CENTER
	col.add_theme_constant_override("separation", 0)
	var top := _lab(_anchor_short(String(card.get("label", ""))), ReadingRoom.mono(), 9, ReadingRoom.INK_3, true)
	top.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	top.clip_text = true
	top.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	top.custom_minimum_size = Vector2(88, 16)
	top.add_theme_constant_override("letter_spacing", 1)
	var glyph := _lab(String(card.get("glyph", "?")), ReadingRoom.serif_italic(), 36, ReadingRoom.PLUM, false)
	glyph.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	glyph.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	glyph.size_flags_vertical = Control.SIZE_EXPAND_FILL
	glyph.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var foot := _lab("anchor", ReadingRoom.mono(), 9, ReadingRoom.INK_3, true)
	foot.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	foot.add_theme_constant_override("letter_spacing", 1)
	foot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	col.add_child(top)
	col.add_child(glyph)
	col.add_child(foot)
	button.add_child(col)
	button.mouse_entered.connect(func() -> void:
		if _anchor_id == cid:
			return
		_lift_anchor(button, 0.0)
	)
	button.mouse_exited.connect(func() -> void:
		if _anchor_id == cid:
			return
		_lift_anchor(button, 8.0)
	)
	button.pressed.connect(func() -> void:
		_anchor_id = cid
		_anchor_go.disabled = false
		_paint_anchor_go()
		for child in _anchor_row.get_children():
			if child.get_child_count() == 0:
				continue
			var other := child.get_child(0) as Button
			if other == null:
				continue
			var on := other == button
			other.add_theme_stylebox_override("normal", _paper_chip(on))
			other.add_theme_stylebox_override("hover", _paper_chip(on))
			if other.has_meta("lift_tw"):
				var old: Tween = other.get_meta("lift_tw")
				if old != null and old.is_valid():
					old.kill()
			other.position.y = 0.0 if on else 8.0
	)
	wrap.add_child(button)
	return wrap


func _lift_anchor(button: Button, y: float) -> void:
	if button.has_meta("lift_tw"):
		var old: Tween = button.get_meta("lift_tw")
		if old != null and old.is_valid():
			old.kill()
	var tw := button.create_tween()
	button.set_meta("lift_tw", tw)
	tw.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(button, "position:y", y, 0.18)


func _cine_column(who: String, expr: String, value: String) -> PanelContainer:
	var panel := PanelContainer.new()
	panel.custom_minimum_size = Vector2(280, 0)
	var box := StyleBoxFlat.new()
	box.bg_color = ReadingRoom.RECESS
	box.set_corner_radius_all(3)
	box.set_border_width_all(1)
	box.border_color = Color(0.764, 0.718, 0.620)
	box.content_margin_left = 16
	box.content_margin_right = 16
	box.content_margin_top = 14
	box.content_margin_bottom = 14
	panel.add_theme_stylebox_override("panel", box)
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 6)
	var who_l := _lab(who, ReadingRoom.mono(), 10, ReadingRoom.INK_3, true)
	var expr_l := _lab(expr, ReadingRoom.serif_italic(), 16, ReadingRoom.INK_2, false)
	expr_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var value_l := _lab(value, ReadingRoom.serif(), 42, ReadingRoom.INK, false)
	value_l.name = "Value"
	var steps := _lab("", ReadingRoom.mono(), 11, ReadingRoom.INK_2, false)
	steps.name = "Steps"
	col.add_child(who_l)
	col.add_child(expr_l)
	col.add_child(value_l)
	col.add_child(steps)
	panel.add_child(col)
	return panel


func _fit_scrim(scrim: ColorRect) -> void:
	set_anchors_preset(Control.PRESET_FULL_RECT)
	offset_left = 0.0
	offset_top = 0.0
	offset_right = 0.0
	offset_bottom = 0.0
	if scrim == null:
		return
	scrim.set_anchors_preset(Control.PRESET_FULL_RECT)
	scrim.offset_left = 0.0
	scrim.offset_top = 0.0
	scrim.offset_right = 0.0
	scrim.offset_bottom = 0.0
	var center := scrim.get_node_or_null("Center") as Control
	if center == null:
		return
	center.set_anchors_preset(Control.PRESET_FULL_RECT)
	center.offset_left = 0.0
	center.offset_top = 0.0
	center.offset_right = 0.0
	center.offset_bottom = 0.0
	var sheet := center.get_node_or_null("Sheet") as Control
	if sheet != null:
		sheet.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		sheet.size_flags_vertical = Control.SIZE_SHRINK_CENTER


func _scrim(node_name: String) -> ColorRect:
	var scrim := ColorRect.new()
	scrim.name = node_name
	scrim.visible = false
	scrim.mouse_filter = Control.MOUSE_FILTER_STOP
	scrim.set_anchors_preset(Control.PRESET_FULL_RECT)
	scrim.color = Color(1, 1, 1, 1)
	scrim.material = ReadingRoom.scrim_material()
	add_child(scrim)
	return scrim


func _sheet(scrim: ColorRect, width: float) -> VBoxContainer:
	var center := CenterContainer.new()
	center.name = "Center"
	center.set_anchors_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	scrim.add_child(center)
	var sheet := PanelContainer.new()
	sheet.name = "Sheet"
	sheet.custom_minimum_size = Vector2(width, 0)
	sheet.mouse_filter = Control.MOUSE_FILTER_STOP
	center.add_child(sheet)
	ReadingRoom.dress_sheet(sheet, 4.0)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 12)
	box.alignment = BoxContainer.ALIGNMENT_CENTER
	sheet.add_child(box)
	ReadingRoom.pad_vbox(box, 28, 22)
	return box


func _lab(text: String, font: Font, size: int, color: Color, upper: bool) -> Label:
	var label := Label.new()
	label.text = text
	label.uppercase = upper
	ReadingRoom.apply_label(label, font, size, color)
	return label


func _paint_confirm() -> void:
	if _confirm == null:
		return
	_confirm.add_theme_font_override("font", ReadingRoom.mono_medium())
	_confirm.add_theme_font_size_override("font_size", 10)
	if _confirm.disabled:
		var dead := ReadingRoom.red_button()
		dead.bg_color = ReadingRoom.PAPER_3
		_confirm.add_theme_color_override("font_color", ReadingRoom.INK_4)
		_confirm.add_theme_stylebox_override("disabled", dead)
		_confirm.add_theme_stylebox_override("normal", dead)
	else:
		_style_red(_confirm)


func _paint_anchor_go() -> void:
	if _anchor_go == null:
		return
	_anchor_go.add_theme_font_override("font", ReadingRoom.mono_medium())
	_anchor_go.add_theme_font_size_override("font_size", 10)
	if _anchor_go.disabled:
		var dead := ReadingRoom.red_button()
		dead.bg_color = ReadingRoom.PAPER_3
		_anchor_go.add_theme_color_override("font_color", ReadingRoom.INK_4)
		_anchor_go.add_theme_stylebox_override("disabled", dead)
	else:
		_style_red(_anchor_go)


func _style_red(button: Button) -> void:
	var fill := ReadingRoom.red_button()
	var hover := ReadingRoom.red_button()
	hover.bg_color = ReadingRoom.RED_2
	button.add_theme_color_override("font_color", ReadingRoom.PAPER)
	button.add_theme_color_override("font_hover_color", ReadingRoom.PAPER)
	button.add_theme_stylebox_override("normal", fill)
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", fill)
	button.add_theme_stylebox_override("focus", fill)


func _style_inkline(button: Button) -> void:
	button.add_theme_font_override("font", ReadingRoom.mono_medium())
	button.add_theme_font_size_override("font_size", 10)
	button.add_theme_color_override("font_color", ReadingRoom.INK_2)
	button.add_theme_color_override("font_hover_color", ReadingRoom.INK)
	var line := StyleBoxFlat.new()
	line.bg_color = Color(0, 0, 0, 0)
	line.set_border_width_all(1)
	line.border_color = Color(0.725, 0.678, 0.580)
	line.set_corner_radius_all(4)
	line.content_margin_left = 12
	line.content_margin_right = 12
	line.content_margin_top = 8
	line.content_margin_bottom = 8
	var hover := line.duplicate() as StyleBoxFlat
	hover.bg_color = ReadingRoom.RECESS
	hover.border_color = ReadingRoom.INK_2
	button.add_theme_stylebox_override("normal", line)
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", hover)
	button.add_theme_stylebox_override("focus", line)


func _paper_chip(on: bool) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = ReadingRoom.PAPER if not on else Color(0.914, 0.835, 0.788)
	box.set_corner_radius_all(4)
	box.set_border_width_all(2 if on else 1)
	box.border_color = ReadingRoom.PLUM if on else Color(0.133, 0.114, 0.086, 0.24)
	box.content_margin_top = 18
	box.content_margin_bottom = 12
	return box
