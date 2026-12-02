## PlayerPanel — dark wood plaque + cream paper boards.
##
## Pure render component: every `.text` value written here originates from
## a player Dictionary handed in via update_from_player(). Function slots
## are static children (count 3). An InkBeat overlay is spawned per live
## ExprLabel so rewrites can crossfade without touching game.gd.

extends VBoxContainer
class_name PlayerPanel

const _InkBeat := preload("res://scripts/InkBeat.gd")

signal plate_submitted(board_id: String, expression: String)
signal plate_picked(board_id: String)
signal letter_picked(board_id: String, letter: String)

@onready var card_panel: PanelContainer = $Card
@onready var name_label: Label = $Card/CardInner/Hero/NameLabel
@onready var hp_bar: ProgressBar = $Card/CardInner/Hero/HPBar
@onready var hp_label: Label = $Card/CardInner/Hero/HPLabel
@onready var trap_slot_indicator: Label = $Card/CardInner/Hero/TrapSlotIndicator
@onready var function_board_panel: BoxContainer = $Card/CardInner/FunctionBoardPanel

## Snapshot sessionId this plaque is rendering. game.gd sets it per seat.
var session_id: String = ""
## When true, the plaque also prints hand count, live/disconnected, and trap
## (3+ seat tables). Two-player keeps that read on the TABLE READ column.
var _roster_extras := false
## "self" or "opp". Empty refuses a drop. game.gd sets this per seat.
var drop_zone: String = ""
var _frame: StyleBoxFlat
var _seat_color: Color = ReadingRoom.BRASS
var _drop_glow := false
## Opponent life sits on the right of their spell. Yours stays on the left.
var _stripe_on_right := false
var _slot_board_id: Array[String] = ["", "", ""]
var _slot_expr: Array[String] = ["", "", ""]
var _slot_active: Array[bool] = [false, false, false]
var _editor_open: Array[bool] = [false, false, false]
## A live board wiped by a 0 HP eval. The formula is already gone.
var _score_notes: Array[String] = ["", "", ""]
var _av_label: Label
var _sub_label: Label
var _sb_paper: StyleBoxFlat
var _sb_paper_dead: StyleBoxFlat
var _sb_paper_glow: StyleBoxFlat
var _var_re: RegEx

const FUNCTION_SLOT_COUNT: int = 3
const SLOT_TILT := [-0.6, 0.55, -0.35]
var _thinking := false
var _think_t := 0.0
var _tgt_t := 0.0
var _targetable_ids: Array = []
var _chosen_board_id := ""
## Display HP the ruler treats as full. The printed number is never clamped.
## The HTML mock fills against S.max 420, which is 42.0 on screen, so a hit
## of 5 is a visible chunk of the track.
const HP_BAR_REFERENCE_MAX: float = 42.0
## HTML prototype uses S.hp.me <= 105 (10.5 displayed) as the resting danger read.
const LOW_HP10_THRESHOLD: int = 105
var _hp_shown := -1.0
var _hp_fill_ratio := 0.0
var _hp_fill_target := -1.0
var _hp_resting_hurt := false
var _hurt_playing := false
var _hurt_gen := 0
var _ruler: Control
var _hp_tween: Tween
var _sheen_tw: Tween
var _sheen_t := 0.0
var _fill_self: Texture2D
var _fill_opp: Texture2D


func _ready() -> void:
	_apply_static_style()
	_install_plate_controls()
	_render_empty()


## One-time theming of the static tree: dark wood plaque, paper boards.
func _apply_static_style() -> void:
	_ensure_hero_extras()
	_frame = StyleBoxFlat.new()
	_frame.bg_color = Color(0, 0, 0, 0)
	_frame.set_corner_radius_all(0)
	_frame.set_border_width_all(0)
	_frame.content_margin_left = 18.0 if _stripe_on_right else 4.0
	_frame.content_margin_right = 18.0 if _stripe_on_right else 4.0
	_frame.content_margin_top = 0.0
	_frame.content_margin_bottom = 0.0
	_frame.shadow_size = 0
	card_panel.add_theme_stylebox_override("panel", _frame)
	mouse_filter = MOUSE_FILTER_STOP

	var hero := get_node_or_null("Card/CardInner/Hero") as Control
	if hero != null:
		hero.custom_minimum_size = Vector2(148, 0)
		hero.add_theme_constant_override("separation", 12)
		if hero.get_node_or_null("SeatLabel") == null:
			var seat_lbl := Label.new()
			seat_lbl.name = "SeatLabel"
			seat_lbl.text = "OPPONENT" if _stripe_on_right else "YOU"
			seat_lbl.visible = not _stripe_on_right
			ReadingRoom.apply_label(seat_lbl, ReadingRoom.mono(), 10, ReadingRoom.CHALK_3)
			hero.add_child(seat_lbl)
			hero.move_child(seat_lbl, 0)

	ReadingRoom.apply_label(name_label, ReadingRoom.serif(), 17, ReadingRoom.CHALK)
	name_label.add_theme_constant_override("outline_size", 0)

	ReadingRoom.apply_label(hp_label, ReadingRoom.mono_medium(), 16, ReadingRoom.CHALK)
	hp_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	hp_label.custom_minimum_size = Vector2(52, 16)
	hp_bar.custom_minimum_size = Vector2(0, 16)
	hp_bar.show_percentage = false
	_ensure_ruler()

	ReadingRoom.apply_label(trap_slot_indicator, ReadingRoom.mono(), 11, ReadingRoom.CHALK_3)

	var iso := get_node_or_null("Card/CardInner/Hero/IsolationBadge") as Label
	if iso != null:
		ReadingRoom.apply_label(iso, ReadingRoom.mono(), 10, ReadingRoom.BRASS)

	if _av_label != null:
		_style_avatar(_av_label)
	if _sub_label != null:
		ReadingRoom.apply_label(_sub_label, ReadingRoom.mono(), 10, ReadingRoom.CHALK_3)
		_sub_label.uppercase = true

	_sb_paper = _make_paper(false, false)
	_sb_paper_dead = _make_paper(true, false)
	_sb_paper_glow = _make_paper(false, true)

	_var_re = RegEx.new()
	_var_re.compile("\\b([xyzt])\\b")

	if function_board_panel != null:
		function_board_panel.add_theme_constant_override("separation", 14)
		function_board_panel.alignment = BoxContainer.ALIGNMENT_CENTER
		function_board_panel.mouse_filter = MOUSE_FILTER_STOP

	_wrap_slots_in_paper()
	for index in range(FUNCTION_SLOT_COUNT):
		var slot := _slot_node(index)
		if slot == null:
			continue
		_ensure_slot_extras(_slot_inner(slot))
		slot.custom_minimum_size = Vector2(296, 156)
		slot.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		slot.mouse_filter = MOUSE_FILTER_STOP
		slot.clip_contents = false
		if not slot.draw.is_connected(_on_slot_draw):
			slot.draw.connect(_on_slot_draw.bind(slot))
		if not slot.resized.is_connected(_on_slot_resized):
			slot.resized.connect(_on_slot_resized.bind(slot))
		_on_slot_resized(slot)
		slot.rotation = deg_to_rad(SLOT_TILT[index])
		if not slot.has_meta("hover_hooked"):
			slot.set_meta("hover_hooked", true)
			slot.mouse_entered.connect(_on_slot_hover.bind(slot, true))
			slot.mouse_exited.connect(_on_slot_hover.bind(slot, false))
		slot.set_meta("slot_index", index)
		ReadingRoom.wrap_for_lift(slot)
		_slip_in(slot, index)

		var expr_label := _expr_label(slot)
		if expr_label != null:
			expr_label.clip_text = true
			expr_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			expr_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
			expr_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			expr_label.size_flags_vertical = Control.SIZE_EXPAND_FILL
			expr_label.custom_minimum_size = Vector2(0, 56)
			ReadingRoom.apply_label(expr_label, ReadingRoom.serif_italic(), 26, ReadingRoom.INK)

		var domain_badge := _domain_badge(slot)
		if domain_badge != null:
			ReadingRoom.apply_label(domain_badge, ReadingRoom.mono(), 10, ReadingRoom.INK_3)
			domain_badge.uppercase = true
			domain_badge.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT

		var depth_badge := _depth_badge(slot)
		if depth_badge != null:
			ReadingRoom.apply_label(depth_badge, ReadingRoom.mono(), 10, ReadingRoom.INK_3)
			depth_badge.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT

		var stamp := _stamp_label(slot)
		if stamp != null:
			_style_stamp(stamp)


func _ensure_hero_extras() -> void:
	var hero := get_node_or_null("Card/CardInner/Hero") as Control
	if hero == null:
		return
	var who_row := hero.get_node_or_null("WhoRow") as HBoxContainer
	if who_row == null:
		who_row = HBoxContainer.new()
		who_row.name = "WhoRow"
		who_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		who_row.add_theme_constant_override("separation", 12)
		who_row.alignment = BoxContainer.ALIGNMENT_CENTER
		hero.add_child(who_row)
		hero.move_child(who_row, 0)
	_av_label = hero.get_node_or_null("AvLabel") as Label
	if _av_label == null:
		_av_label = who_row.get_node_or_null("AvLabel") as Label
	if _av_label == null:
		_av_label = Label.new()
		_av_label.name = "AvLabel"
		_av_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		_av_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		_av_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
		who_row.add_child(_av_label)
	elif _av_label.get_parent() != who_row:
		_av_label.reparent(who_row)
	var who_col := who_row.get_node_or_null("WhoCol") as VBoxContainer
	if who_col == null:
		who_col = VBoxContainer.new()
		who_col.name = "WhoCol"
		who_col.mouse_filter = Control.MOUSE_FILTER_IGNORE
		who_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		who_col.add_theme_constant_override("separation", 2)
		who_col.alignment = BoxContainer.ALIGNMENT_CENTER
		who_row.add_child(who_col)
	if name_label != null and name_label.get_parent() != who_col:
		name_label.reparent(who_col)
	_sub_label = hero.get_node_or_null("SubLabel") as Label
	if _sub_label == null:
		_sub_label = who_col.get_node_or_null("SubLabel") as Label
	if _sub_label == null:
		_sub_label = Label.new()
		_sub_label.name = "SubLabel"
		_sub_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
		who_col.add_child(_sub_label)
	elif _sub_label.get_parent() != who_col:
		_sub_label.reparent(who_col)
	# Ruler wrap: HPBar on the left, HPLabel on the right (matching HTML .ruler-wrap)
	var ruler_wrap := hero.get_node_or_null("RulerWrap") as HBoxContainer
	if ruler_wrap == null:
		ruler_wrap = HBoxContainer.new()
		ruler_wrap.name = "RulerWrap"
		ruler_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
		ruler_wrap.add_theme_constant_override("separation", 10)
		ruler_wrap.alignment = BoxContainer.ALIGNMENT_CENTER
		hero.add_child(ruler_wrap)
		hero.move_child(ruler_wrap, 1)
	if hp_bar != null:
		if hp_bar.get_parent() != ruler_wrap:
			hp_bar.reparent(ruler_wrap)
		hp_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		hp_bar.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	if hp_label != null:
		if hp_label.get_parent() != ruler_wrap:
			hp_label.reparent(ruler_wrap)
		hp_label.size_flags_horizontal = Control.SIZE_SHRINK_END
	if trap_slot_indicator != null:
		trap_slot_indicator.visible = false


func _style_avatar(av: Label) -> void:
	av.custom_minimum_size = Vector2(42, 42)
	av.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	ReadingRoom.apply_label(av, ReadingRoom.serif(), 19, ReadingRoom.CHALK)
	var box := StyleBoxFlat.new()
	box.bg_color = ReadingRoom.PANEL_3
	box.set_corner_radius_all(4)
	box.set_border_width_all(1)
	box.border_color = ReadingRoom.LINE_LIT
	av.add_theme_stylebox_override("normal", box)


func _style_stamp(stamp: Label) -> void:
	ReadingRoom.apply_label(stamp, ReadingRoom.mono(), 11, ReadingRoom.RED)
	stamp.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	stamp.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	stamp.rotation_degrees = -7.0
	stamp.modulate = Color(1, 1, 1, 0.62)
	stamp.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var box := StyleBoxFlat.new()
	box.bg_color = Color(0, 0, 0, 0)
	box.set_border_width_all(2)
	box.border_color = ReadingRoom.RED
	box.set_corner_radius_all(2)
	box.content_margin_left = 10
	box.content_margin_right = 10
	box.content_margin_top = 6
	box.content_margin_bottom = 6
	stamp.add_theme_stylebox_override("normal", box)


func _make_paper(dead: bool, glow: bool) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	if dead:
		sb.bg_color = Color(0.859, 0.820, 0.737)
	else:
		sb.bg_color = ReadingRoom.PAPER.lerp(ReadingRoom.PAPER_2, 0.32)
	sb.set_corner_radius_all(3)
	sb.corner_detail = 6
	sb.anti_aliasing = true
	sb.anti_aliasing_size = 0.4
	sb.content_margin_left = 16
	sb.content_margin_right = 16
	sb.content_margin_top = 12
	sb.content_margin_bottom = 12
	# HTML boards: no ink box, inset highlight + drop shadow only.
	sb.border_width_top = 1
	sb.border_color = Color(1, 1, 1, 0.70)
	sb.shadow_color = Color(0, 0, 0, 0.62)
	sb.shadow_size = 16
	sb.shadow_offset = Vector2(0, 8)
	if glow:
		sb.set_border_width_all(0)
		sb.border_width_top = 1
		sb.border_color = Color(1, 1, 1, 0.70)
		sb.shadow_color = Color(ReadingRoom.BRASS.r, ReadingRoom.BRASS.g, ReadingRoom.BRASS.b, 0.35)
		sb.shadow_size = 18
	elif dead:
		sb.border_color = Color(1, 1, 1, 0.35)
		sb.shadow_size = 10
	return sb


func _ensure_slot_extras(slot: Control) -> void:
	if slot.get_node_or_null("TopPad") == null:
		var pad := Control.new()
		pad.name = "TopPad"
		pad.custom_minimum_size = Vector2(0, 2)
		pad.mouse_filter = Control.MOUSE_FILTER_IGNORE
		slot.add_child(pad)
		slot.move_child(pad, 0)
	if slot.get_node_or_null("HeadRow") == null:
		var domain := slot.get_node_or_null("DomainBadge") as Label
		var depth := slot.get_node_or_null("DepthBadge") as Label
		var head := HBoxContainer.new()
		head.name = "HeadRow"
		head.mouse_filter = Control.MOUSE_FILTER_IGNORE
		head.add_theme_constant_override("separation", 8)
		slot.add_child(head)
		slot.move_child(head, 1)
		if domain != null:
			domain.reparent(head)
			domain.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		if depth != null:
			depth.reparent(head)
	if slot.get_node_or_null("FootRule") == null:
		var rule := ColorRect.new()
		rule.name = "FootRule"
		rule.custom_minimum_size = Vector2(0, 1)
		rule.mouse_filter = Control.MOUSE_FILTER_IGNORE
		rule.color = Color(ReadingRoom.INK.r, ReadingRoom.INK.g, ReadingRoom.INK.b, 0.14)
		slot.add_child(rule)
	if slot.get_node_or_null("FootRow") == null:
		var foot := HBoxContainer.new()
		foot.name = "FootRow"
		foot.mouse_filter = Control.MOUSE_FILTER_IGNORE
		foot.add_theme_constant_override("separation", 8)
		slot.add_child(foot)
		var vars_row := slot.get_node_or_null("VarsRow") as HBoxContainer
		if vars_row == null:
			vars_row = HBoxContainer.new()
			vars_row.name = "VarsRow"
			vars_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
			vars_row.add_theme_constant_override("separation", 5)
			foot.add_child(vars_row)
		else:
			vars_row.reparent(foot)
		vars_row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var state_lbl := Label.new()
		state_lbl.name = "StateLabel"
		state_lbl.text = "LIVE"
		state_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		state_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		state_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		ReadingRoom.apply_label(state_lbl, ReadingRoom.mono(), 9, ReadingRoom.INK_3)
		foot.add_child(state_lbl)
	var expr := _expr_label(slot)
	if expr != null and expr.get_node_or_null("StampLabel") == null:
		var stamp := Label.new()
		stamp.name = "StampLabel"
		stamp.text = "DEAD BOARD"
		stamp.visible = false
		stamp.set_anchors_preset(Control.PRESET_CENTER)
		stamp.grow_horizontal = Control.GROW_DIRECTION_BOTH
		stamp.grow_vertical = Control.GROW_DIRECTION_BOTH
		expr.add_child(stamp)


func _on_slot_resized(slot: Control) -> void:
	slot.pivot_offset = slot.size * 0.5
	slot.queue_redraw()


func _wrap_slots_in_paper() -> void:
	if function_board_panel == null:
		return
	var i := 0
	while i < function_board_panel.get_child_count():
		var slot := function_board_panel.get_child(i) as Control
		i += 1
		if slot == null or bool(slot.get_meta("paper_slot", false)):
			continue
		if slot is Panel and slot.get_node_or_null("Inner") != null:
			slot.set_meta("paper_slot", true)
			_dress_slot_paper(slot)
			continue
		var host := slot.get_parent()
		var idx := slot.get_index()
		var keep_name := slot.name
		slot.name = "Inner"
		var panel := Panel.new()
		panel.name = keep_name
		panel.visible = slot.visible
		panel.custom_minimum_size = slot.custom_minimum_size
		panel.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		panel.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		panel.mouse_filter = Control.MOUSE_FILTER_STOP
		panel.clip_contents = false
		panel.set_meta("paper_slot", true)
		host.add_child(panel)
		host.move_child(panel, idx)
		slot.reparent(panel)
		slot.visible = true
		slot.mouse_filter = Control.MOUSE_FILTER_IGNORE
		slot.layout_mode = 1
		slot.set_anchors_preset(Control.PRESET_FULL_RECT)
		slot.offset_left = 16
		slot.offset_top = 12
		slot.offset_right = -16
		slot.offset_bottom = -12
		_dress_slot_paper(panel)


func _dress_slot_paper(panel: Control) -> void:
	var mat := ReadingRoom.dress_paper(panel, 3.0, 0.0, 22.0, 0.0)
	panel.set_meta("paper_mat", mat)


func _slot_inner(slot: Control) -> Control:
	var inner := slot.get_node_or_null("Inner") as Control
	return inner if inner != null else slot


func _slot_mat(slot: Control) -> ShaderMaterial:
	if slot != null and slot.has_meta("paper_mat"):
		return slot.get_meta("paper_mat") as ShaderMaterial
	var stock := slot.get_node_or_null("PaperStock") as ColorRect if slot != null else null
	if stock != null:
		return stock.material as ShaderMaterial
	return null


func _on_slot_draw(slot: Control) -> void:
	var dead := false
	var idx := int(slot.get_meta("slot_index", slot.get_index()))
	if idx >= 0 and idx < FUNCTION_SLOT_COUNT:
		dead = not _slot_active[idx] and _slot_board_id[idx] != ""
		if not slot.visible:
			return
	var glow := 0.0
	var board_id := ""
	if idx >= 0 and idx < FUNCTION_SLOT_COUNT:
		board_id = _slot_board_id[idx]
	var targeting := board_id != "" and _targetable_ids.has(board_id)
	var chosen := board_id != "" and board_id == _chosen_board_id
	if _drop_glow and not dead:
		glow = 0.85
	elif targeting or chosen:
		glow = 0.72 if targeting else 0.55
	else:
		glow = float(slot.get_meta("think", 0.0))
	var ink_glow := float(slot.get_meta("ink_glow", 0.0))
	if ink_glow > glow:
		glow = ink_glow
	ReadingRoom.tint_paper(slot, 1.0 if dead else 0.0, glow)
	var mat := _slot_mat(slot)
	if mat != null:
		mat.set_shader_parameter("dead", 1.0 if dead else 0.0)
		mat.set_shader_parameter("glow_amt", glow)
	if (_drop_glow or targeting or chosen) and not dead:
		var pulse := 0.5 + 0.5 * sin(_tgt_t * TAU / 1.5)
		var pad := 7.0 + 4.0 * pulse if targeting else 7.0
		var col := ReadingRoom.BRASS
		var alpha := 0.75
		if targeting:
			alpha = lerpf(0.30, 0.75, pulse)
		elif chosen:
			col = ReadingRoom.PLUM
			alpha = 0.70
		_draw_dashed_rect(
			slot,
			Rect2(Vector2(-pad, -pad), slot.size + Vector2(pad * 2.0, pad * 2.0)),
			Color(col.r, col.g, col.b, alpha)
		)


func _draw_dashed_rect(ci: Control, rect: Rect2, color: Color) -> void:
	var dash := 5.0
	var gap := 4.0
	var corners := [
		rect.position,
		rect.position + Vector2(rect.size.x, 0.0),
		rect.position + rect.size,
		rect.position + Vector2(0.0, rect.size.y),
	]
	for i in range(4):
		_draw_dashed_line(ci, corners[i], corners[(i + 1) % 4], color, dash, gap)


func _draw_dashed_line(ci: Control, a: Vector2, b: Vector2, color: Color, dash: float, gap: float) -> void:
	var delta := b - a
	var length := delta.length()
	if length < 1.0:
		return
	var dir := delta / length
	var pos := 0.0
	var draw_on := true
	while pos < length:
		var span := dash if draw_on else gap
		var next := minf(pos + span, length)
		if draw_on:
			ci.draw_line(a + dir * pos, a + dir * next, color, 2.0)
		pos = next
		draw_on = not draw_on


func _ensure_ruler() -> void:
	if hp_bar == null:
		return
	hp_bar.custom_minimum_size = Vector2(0, 16)
	hp_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hp_bar.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	hp_bar.max_value = HP_BAR_REFERENCE_MAX
	hp_bar.show_percentage = false
	# The bar's own chrome is the old box row. The ruler child draws the track.
	hp_bar.self_modulate = Color(1, 1, 1, 0)
	var empty := StyleBoxEmpty.new()
	hp_bar.add_theme_stylebox_override("background", empty)
	hp_bar.add_theme_stylebox_override("fill", empty)
	var old_ticks := hp_bar.get_node_or_null("Ticks")
	if old_ticks != null:
		old_ticks.queue_free()
	var old_sheen := hp_bar.get_node_or_null("Sheen")
	if old_sheen != null:
		old_sheen.queue_free()
	if _fill_self == null:
		_fill_self = _hp_gradient(ReadingRoom.BRASS_2, ReadingRoom.BRASS)
		_fill_opp = _hp_gradient(Color("7e2a21"), ReadingRoom.RED_2)
	_ruler = hp_bar.get_node_or_null("RulerDraw") as Control
	if _ruler != null:
		return
	_ruler = Control.new()
	_ruler.name = "RulerDraw"
	_ruler.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_ruler.set_anchors_preset(Control.PRESET_FULL_RECT)
	_ruler.draw.connect(_draw_ruler)
	hp_bar.add_child(_ruler)
	if not hp_bar.resized.is_connected(_ruler.queue_redraw):
		hp_bar.resized.connect(_ruler.queue_redraw)


func _hp_gradient(a: Color, b: Color) -> Texture2D:
	var grad := Gradient.new()
	grad.set_color(0, a)
	grad.set_color(1, b)
	var tex := GradientTexture2D.new()
	tex.gradient = grad
	tex.width = 128
	tex.height = 8
	tex.fill_from = Vector2(0.0, 0.5)
	tex.fill_to = Vector2(1.0, 0.5)
	return tex


func _style_hp_bar() -> void:
	_ensure_ruler()
	if _ruler != null:
		_ruler.queue_redraw()


func _draw_ruler() -> void:
	if _ruler == null:
		return
	var s := _ruler.size
	if s.x < 4.0 or s.y < 4.0:
		return
	# HTML .ruler is 16px. The track sits at top 1px, height 8, border included.
	var track := Rect2(0.0, 1.0, s.x, 8.0)
	var inner := Rect2(1.0, 2.0, maxf(0.0, s.x - 2.0), 6.0)
	_ruler.draw_rect(inner, ReadingRoom.LINE_DARK, true)
	var fill_w := inner.size.x * clampf(_hp_fill_ratio, 0.0, 1.0)
	if fill_w > 0.4:
		var fill := Rect2(inner.position, Vector2(fill_w, inner.size.y))
		var tex := _fill_opp if _stripe_on_right else _fill_self
		if tex != null:
			_ruler.draw_texture_rect(tex, fill, false)
		_draw_hp_sheen(fill)
	_ruler.draw_rect(track, ReadingRoom.LINE_LIT, false, 1.0)
	var tick := Color(ReadingRoom.TICK.r, ReadingRoom.TICK.g, ReadingRoom.TICK.b, 0.9)
	var x := 11.0
	while x < s.x - 0.5:
		_ruler.draw_line(Vector2(x, 0.0), Vector2(x, s.y), tick, 1.0)
		x += 12.0


func _draw_hp_sheen(fill: Rect2) -> void:
	if fill.size.x < 6.0:
		return
	var u := 0.0
	if _sheen_t < 0.55:
		u = _sheen_t / 0.55
	elif _sheen_t < 0.70:
		u = 1.0
	else:
		u = 1.0 - (_sheen_t - 0.70) / 0.30
	var band := maxf(8.0, fill.size.x * 0.42)
	var x0 := fill.position.x + lerpf(-band, fill.size.x, u)
	var left := maxf(x0, fill.position.x)
	var right := minf(x0 + band, fill.position.x + fill.size.x)
	if right - left < 1.0:
		return
	var mid := (left + right) * 0.5
	var slices := 5
	var step := (right - left) / float(slices)
	for i in slices:
		var sx := left + step * float(i)
		var dist := absf((sx + step * 0.5) - mid) / (band * 0.5)
		var alpha := (1.0 - clampf(dist, 0.0, 1.0)) * 0.45
		_ruler.draw_rect(Rect2(sx, fill.position.y, step + 0.5, fill.size.y), Color(1, 1, 1, alpha), true)


func _present_hp(hp10: int, ever_gained: bool) -> void:
	var display := float(hp10) / 10.0
	hp_label.text = "%.1f" % display
	_hp_resting_hurt = ever_gained and hp10 <= LOW_HP10_THRESHOLD
	var first := _hp_shown < 0.0
	var changed := not first and not is_equal_approx(display, _hp_shown)
	_set_hp_fill(display, not first)
	if changed:
		hp_label.add_theme_color_override("font_color", ReadingRoom.RED_2)
		_hurt_pop()
	elif not _hurt_playing:
		_paint_hp_color()


func _paint_hp_color() -> void:
	if hp_label == null:
		return
	var ink := ReadingRoom.RED_2 if _hp_resting_hurt else ReadingRoom.CHALK
	hp_label.add_theme_color_override("font_color", ink)


func _set_hp_fill(display: float, animate: bool) -> void:
	var target := clampf(display / HP_BAR_REFERENCE_MAX, 0.0, 1.0)
	_hp_shown = display
	if hp_bar != null:
		hp_bar.max_value = HP_BAR_REFERENCE_MAX
		hp_bar.value = minf(maxf(display, 0.0), HP_BAR_REFERENCE_MAX)
	# Snapshots arrive about 10 times a second. Restarting the 0.75s ease on
	# each one would freeze the fill short of the new width.
	if animate and is_equal_approx(target, _hp_fill_target):
		return
	_hp_fill_target = target
	if not animate or is_equal_approx(target, _hp_fill_ratio):
		if _hp_tween != null and _hp_tween.is_valid():
			_hp_tween.kill()
		_hp_fill_ratio = target
		_sync_sheen()
		if _ruler != null:
			_ruler.queue_redraw()
		return
	if _hp_tween != null and _hp_tween.is_valid():
		_hp_tween.kill()
	_hp_tween = create_tween()
	_hp_tween.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	_hp_tween.tween_method(_apply_fill_ratio, _hp_fill_ratio, target, 0.75)


func _apply_fill_ratio(v: float) -> void:
	_hp_fill_ratio = v
	_sync_sheen()
	if _ruler != null:
		_ruler.queue_redraw()


func _sync_sheen() -> void:
	var want := _hp_fill_ratio > 0.02
	var running := _sheen_tw != null and _sheen_tw.is_valid()
	if want == running:
		return
	if not want:
		_sheen_tw.kill()
		_sheen_tw = null
		_sheen_t = 0.0
		return
	_sheen_tw = create_tween()
	_sheen_tw.set_loops()
	_sheen_tw.tween_method(_on_sheen, 0.0, 1.0, 2.6)


func _on_sheen(t: float) -> void:
	_sheen_t = t
	if _ruler != null:
		_ruler.queue_redraw()


## `player` is one entry from GameModel.state.players (a Dictionary), or {}
## when the player has not joined yet / data is unavailable. `hp_prefix` is
## prepended to the HP readout (e.g. "Your HP: ", "Opponent HP: ").
func update_from_player(player: Dictionary, display_name_fallback: String = "", hp_prefix: String = "") -> void:
	if player.is_empty():
		_render_empty(display_name_fallback, hp_prefix)
		return

	var display_name := String(player.get("displayName", display_name_fallback))
	name_label.text = display_name
	_set_avatar_letter(display_name)

	var hp10: int = int(player.get("hp10", 0))
	var ever_gained: bool = bool(player.get("everGainedHP", false))
	_present_hp(hp10, ever_gained)

	## Opponent snapshots hide the armed card's id entirely and expose only
	## the `trapSet` boolean (docs §16 privacy, wave-9 T5); the owner view
	## still carries trapCardId.
	var trap_card_id: String = String(player.get("trapCardId", ""))
	var trap_set: bool = trap_card_id != "" or bool(player.get("trapSet", false))
	trap_slot_indicator.text = "Trap set" if trap_set else "Trap: empty"
	trap_slot_indicator.add_theme_color_override(
		"font_color", ReadingRoom.CHALK_2 if trap_set else ReadingRoom.CHALK_3
	)

	var boards: Array = player.get("boards", [])
	var sub_domain := ""
	for index in range(FUNCTION_SLOT_COUNT):
		var slot := _slot_node(index)
		if slot == null:
			continue
		var expr_label := _expr_label(slot)
		var domain_badge := _domain_badge(slot)
		var depth_badge := _depth_badge(slot)
		var stamp := _stamp_label(slot)
		var state_lbl := _find_in_slot(slot, "StateLabel") as Label

		if index < boards.size():
			_set_slot_shown(slot, true)
			var board: Dictionary = boards[index]
			_slot_board_id[index] = String(board.get("boardId", ""))
			var prev_expr: String = _slot_expr[index]
			_slot_expr[index] = String(board.get("expression", ""))
			var alive: bool = board.get("isActive", true) != false
			_slot_active[index] = alive
			var domain_text := _pretty_domain(String(board.get("domain", "")))
			if state_lbl != null:
				state_lbl.text = "LIVE" if alive else "DEAD"
			if not alive:
				if expr_label != null:
					_ink_clear(expr_label)
					expr_label.text = "DESTROYED"
					ReadingRoom.apply_label(expr_label, ReadingRoom.mono(), 12, ReadingRoom.INK_3)
				if domain_badge != null:
					domain_badge.text = domain_text
				if depth_badge != null:
					depth_badge.text = "complexity 0"
				_score_notes[index] = ""
				_fill_vars(slot, "")
				if stamp != null:
					stamp.visible = true
			else:
				var expression: String = _slot_expr[index]
				if expression != "":
					_score_notes[index] = ""
				var note: String = _score_notes[index]
				if expr_label != null:
					if expression != "":
						expr_label.text = expression
						ReadingRoom.apply_label(expr_label, ReadingRoom.serif_italic(), 26 if _stripe_on_right else 31, ReadingRoom.INK)
						_ink_sync(slot, expr_label, prev_expr, expression)
					elif note != "":
						_ink_clear(expr_label)
						expr_label.text = note
						ReadingRoom.apply_label(expr_label, ReadingRoom.mono(), 11, ReadingRoom.BRASS_2)
					else:
						_ink_clear(expr_label)
						expr_label.text = "EVALUATED"
						ReadingRoom.apply_label(expr_label, ReadingRoom.mono(), 11, ReadingRoom.INK_3)
				if domain_badge != null:
					domain_badge.text = domain_text
				if depth_badge != null:
					var vars_n := _expr_vars(expression).size()
					var cx := maxi(int(board.get("compositionDepth", 0)), vars_n + (1 if expression.contains("+") or expression.contains("-") else 0)) if expression != "" else 0
					depth_badge.text = "complexity %d" % cx
				_fill_vars(slot, expression)
				if stamp != null:
					stamp.visible = false
				if sub_domain == "" and domain_text != "":
					sub_domain = domain_text
		else:
			_set_slot_shown(slot, index == 0)
			_slot_board_id[index] = ""
			_slot_expr[index] = ""
			_slot_active[index] = false
			_score_notes[index] = ""
			if state_lbl != null:
				state_lbl.text = "LIVE"
			if expr_label != null:
				_ink_clear(expr_label)
				expr_label.text = "(empty)"
				ReadingRoom.apply_label(expr_label, ReadingRoom.serif_italic(), 26, ReadingRoom.INK_3)
			if domain_badge != null:
				domain_badge.text = ""
			if depth_badge != null:
				depth_badge.text = ""
			_fill_vars(slot, "")
			if stamp != null:
				stamp.visible = false
		if domain_badge != null:
			domain_badge.visible = domain_badge.text != ""
		if depth_badge != null:
			depth_badge.visible = depth_badge.text != ""
		slot.queue_redraw()
	_paint_status_line(player, sub_domain)
	_apply_row_density(max(1, mini(boards.size(), FUNCTION_SLOT_COUNT)))


func _render_empty(display_name_fallback: String = "", hp_prefix: String = "") -> void:
	name_label.text = display_name_fallback
	_set_avatar_letter(display_name_fallback)
	_present_hp(0, false)
	trap_slot_indicator.text = "Trap: empty"
	trap_slot_indicator.add_theme_color_override("font_color", ReadingRoom.CHALK_3)
	_paint_status_line({}, "")
	for index in range(FUNCTION_SLOT_COUNT):
		var slot := _slot_node(index)
		if slot == null:
			continue
		_set_slot_shown(slot, index == 0)
		_slot_board_id[index] = ""
		_slot_expr[index] = ""
		_slot_active[index] = false
		_score_notes[index] = ""
		var empty_expr := _expr_label(slot)
		if empty_expr != null:
			_ink_clear(empty_expr)
			empty_expr.text = "(empty)"
			ReadingRoom.apply_label(empty_expr, ReadingRoom.serif_italic(), 26, ReadingRoom.INK_3)
		var domain_badge := _domain_badge(slot)
		var depth_badge := _depth_badge(slot)
		if domain_badge != null:
			domain_badge.text = ""
			domain_badge.visible = false
		if depth_badge != null:
			depth_badge.text = ""
			depth_badge.visible = false
		_fill_vars(slot, "")
		var stamp := _stamp_label(slot)
		if stamp != null:
			stamp.visible = false
		slot.queue_redraw()
	_apply_row_density(1)


func set_roster_extras(on: bool) -> void:
	_roster_extras = on
	if trap_slot_indicator != null:
		trap_slot_indicator.visible = on


func isolation_badge() -> Label:
	return get_node_or_null("Card/CardInner/Hero/IsolationBadge") as Label


func _paint_status_line(player: Dictionary, sub_domain: String) -> void:
	if _sub_label == null:
		return
	var bits: PackedStringArray = []
	if sub_domain != "":
		bits.append(sub_domain)
	if not player.is_empty():
		if _roster_extras:
			bits.append("%d in hand" % int(player.get("handCount", 0)))
		if player.has("isConnected") and not bool(player.get("isConnected", true)):
			bits.append("disconnected")
		elif _roster_extras:
			bits.append("live")
	_sub_label.text = " · ".join(bits)
	_sub_label.visible = _sub_label.text != ""


func _set_avatar_letter(display_name: String) -> void:
	if _av_label == null:
		return
	var trimmed := display_name.strip_edges()
	_av_label.text = trimmed.substr(0, 1).to_upper() if trimmed != "" else "?"


func _pretty_domain(raw: String) -> String:
	match raw.to_lower():
		"poly", "r", "polynomial":
			return "polynomial"
		"trig", "trigonometric":
			return "trigonometric"
		"rat", "rational":
			return "rational"
		"vector":
			return "vector"
		"matrix":
			return "matrix"
		"exp", "exponential":
			return "exponential"
		"log", "logarithmic":
			return "logarithmic"
		_:
			return raw if raw != "" else "polynomial"


func _fill_vars(slot: Control, expression: String) -> void:
	var row := _vars_row(slot)
	if row == null:
		return
	for child in row.get_children():
		row.remove_child(child)
		child.queue_free()
	var letters := _expr_vars(expression)
	row.visible = true
	if letters.is_empty():
		var dash := Label.new()
		dash.text = "–"
		dash.custom_minimum_size = Vector2(20, 20)
		dash.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		dash.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		dash.mouse_filter = Control.MOUSE_FILTER_IGNORE
		ReadingRoom.apply_label(dash, ReadingRoom.serif_italic(), 13, ReadingRoom.INK_3)
		var box := StyleBoxFlat.new()
		box.bg_color = Color(0, 0, 0, 0)
		box.set_corner_radius_all(2)
		box.set_border_width_all(1)
		box.border_color = Color(ReadingRoom.INK.r, ReadingRoom.INK.g, ReadingRoom.INK.b, 0.28)
		box.content_margin_left = 5
		box.content_margin_right = 5
		dash.add_theme_stylebox_override("normal", box)
		row.add_child(dash)
		return
	for letter in letters:
		var chip := Label.new()
		chip.text = letter
		chip.custom_minimum_size = Vector2(20, 20)
		chip.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		chip.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		chip.mouse_filter = Control.MOUSE_FILTER_IGNORE
		ReadingRoom.apply_label(chip, ReadingRoom.serif_italic(), 13, ReadingRoom.INK_2)
		var box := StyleBoxFlat.new()
		box.bg_color = Color(0, 0, 0, 0)
		box.set_corner_radius_all(2)
		box.set_border_width_all(1)
		# HTML .var is one ink hairline, not a colored window per letter.
		box.border_color = Color(ReadingRoom.INK.r, ReadingRoom.INK.g, ReadingRoom.INK.b, 0.28)
		box.content_margin_left = 5
		box.content_margin_right = 5
		chip.add_theme_stylebox_override("normal", box)
		row.add_child(chip)


func _expr_vars(expr: String) -> PackedStringArray:
	var out: PackedStringArray = []
	if expr == "" or _var_re == null:
		return out
	for m in _var_re.search_all(expr.to_lower()):
		var v := String(m.get_string(1))
		if not out.has(v):
			out.append(v)
	return out


## Row density follows the server's three-board cap. Paper boards stay
## readable; multi-board states compact slightly rather than spilling.
func _apply_row_density(slot_count: int) -> void:
	var row_height: float = 156.0
	var font_size: int = 28
	if slot_count == 2:
		row_height = 132.0
		font_size = 24
	elif slot_count >= 3:
		row_height = 118.0
		font_size = 22
	var editor_height: float = 48.0 if slot_count == 1 else 40.0
	for index in range(FUNCTION_SLOT_COUNT):
		var slot := _slot_node(index)
		if slot == null:
			continue
		slot.custom_minimum_size = Vector2(296 if slot_count == 1 else 248, row_height)
		# The lift wrap is what the row measures. A stale wrap width leaves
		# the paper in the first of three invisible slots, glued to the left.
		var wrap := slot.get_parent() as Control
		if wrap != null and bool(wrap.get_meta("lift_wrap", false)):
			wrap.custom_minimum_size = slot.custom_minimum_size
		var expr_label := _expr_label(slot)
		if expr_label != null:
			# HTML .expr min-height is 60. Taller than the paper, the variable
			# chips drop out under the slip and read as loose windows.
			var expr_h := 60.0
			if slot_count == 2:
				expr_h = 48.0
			elif slot_count >= 3:
				expr_h = 40.0
			expr_label.custom_minimum_size = Vector2(0, expr_h)
			expr_label.add_theme_font_size_override("font_size", font_size)
		var editor := _plate_editor(slot)
		if editor != null:
			editor.custom_minimum_size = Vector2(180, editor_height)
			editor.add_theme_font_size_override("font_size", 16)
		var submit := _plate_submit(slot)
		if submit != null:
			submit.custom_minimum_size = Vector2(88, editor_height)
			submit.add_theme_font_size_override("font_size", 14)


## Life plaque on the right (opponent) or the left (you). The thick rim
## faces the spell so the two seats mirror across the felt.
func set_hero_on_right(on_right: bool) -> void:
	_stripe_on_right = on_right
	if _frame != null:
		_frame.content_margin_left = 18.0 if _stripe_on_right else 4.0
		_frame.content_margin_right = 18.0 if _stripe_on_right else 4.0
	var hero := get_node_or_null("Card/CardInner/Hero") as Control
	if hero != null:
		var seat_lbl := hero.get_node_or_null("SeatLabel") as Label
		if seat_lbl != null:
			seat_lbl.text = "OPPONENT" if _stripe_on_right else "YOU"
			seat_lbl.visible = not _stripe_on_right
		if hero.get_parent() != null:
			var inner := hero.get_parent()
			inner.move_child(hero, inner.get_child_count() - 1 if on_right else 0)
	_style_hp_bar()


## Seat color. Local bar is brass, opponent is crimson; the plaque stays wood.
func set_frame_color(color: Color) -> void:
	_seat_color = color
	if _frame == null:
		return
	if not _drop_glow:
		_frame.border_color = ReadingRoom.LINE_LIT
		_frame.shadow_color = Color(0, 0, 0, 0.45)
	_style_hp_bar()


## Brass dashed rim on the paper boards while a dragged card can land.
func _wants_process() -> bool:
	return _thinking or _drop_glow or not _targetable_ids.is_empty() or _chosen_board_id != ""


func set_thinking(on: bool) -> void:
	_thinking = on
	set_process(_wants_process())
	if not on:
		for index in range(FUNCTION_SLOT_COUNT):
			var slot := _slot_node(index)
			if slot != null:
				slot.set_meta("think", 0.0)
				slot.queue_redraw()


func _process(delta: float) -> void:
	if not _wants_process():
		return
	_think_t += delta
	_tgt_t += delta
	if not _targetable_ids.is_empty() or _chosen_board_id != "":
		for index in range(FUNCTION_SLOT_COUNT):
			var marked := _slot_node(index)
			if marked != null:
				marked.queue_redraw()
	if _thinking:
		var pulse := 0.5 + 0.5 * sin(_think_t * TAU / 3.2)
		for index in range(FUNCTION_SLOT_COUNT):
			var slot := _slot_node(index)
			if slot == null or not slot.visible:
				continue
			# HTML thinkBreathe peaks at a 1px ring of .22, with no blur.
			slot.set_meta("think", lerpf(0.0, 0.30, pulse))
			slot.queue_redraw()
	elif _drop_glow:
		var pulse := 0.5 + 0.5 * sin(_think_t * TAU / 1.5)
		for index in range(FUNCTION_SLOT_COUNT):
			var slot := _slot_node(index)
			if slot == null or not slot.visible:
				continue
			slot.set_meta("think", 0.45 + 0.55 * pulse)
			slot.queue_redraw()


func hit_shake(index := 0) -> void:
	var slot := _slot_node(index)
	if slot == null:
		return
	var origin := slot.position
	var tw := slot.create_tween()
	tw.tween_property(slot, "position", origin + Vector2(-7, 2), 0.05)
	tw.tween_property(slot, "position", origin + Vector2(6, -3), 0.08)
	tw.tween_property(slot, "position", origin + Vector2(-3, 1), 0.09)
	tw.tween_property(slot, "position", origin + Vector2(2, -1), 0.08)
	tw.tween_property(slot, "position", origin, 0.09)


func flash_up(index := 0) -> void:
	var slot := _slot_node(index)
	if slot == null:
		return
	ReadingRoom.tint_paper(slot, 0.0, 1.0)
	var tw := slot.create_tween()
	tw.tween_method(func(g: float) -> void:
		if is_instance_valid(slot):
			ReadingRoom.tint_paper(slot, 0.0, g)
	, 1.0, 0.0, 0.8)


func erase_sweep(index := 0) -> void:
	var slot := _slot_node(index)
	if slot == null:
		return
	var sweep := slot.get_node_or_null("EraseSweep") as ColorRect
	if sweep == null:
		sweep = ColorRect.new()
		sweep.name = "EraseSweep"
		sweep.mouse_filter = Control.MOUSE_FILTER_IGNORE
		sweep.color = ReadingRoom.PAPER_2
		sweep.set_anchors_preset(Control.PRESET_FULL_RECT)
		sweep.offset_left = 0
		sweep.offset_top = 0
		sweep.offset_right = 0
		sweep.offset_bottom = 0
		slot.add_child(sweep)
	sweep.visible = true
	sweep.position = Vector2.ZERO
	sweep.size = slot.size
	var tw := sweep.create_tween()
	tw.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(sweep, "position:x", slot.size.x, 0.7)
	tw.tween_callback(func() -> void:
		if is_instance_valid(sweep):
			sweep.visible = false
	)


func _slip_in(slot: Control, index: int) -> void:
	# HTML slipIn: opacity 0, translateY(-14), scale .965, spring 0.5s.
	var shot := get_tree() != null and get_tree().current_scene != null \
		and String(get_tree().current_scene.scene_file_path).contains("screenshot")
	if shot:
		slot.modulate.a = 1.0
		slot.scale = Vector2.ONE
		return
	slot.modulate.a = 0.0
	slot.scale = Vector2(0.965, 0.965)
	var mid := slot.size * 0.5
	if mid == Vector2.ZERO:
		mid = slot.custom_minimum_size * 0.5
	slot.pivot_offset = mid + Vector2(0, 14.0)
	var tw := slot.create_tween()
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_interval(0.04 * float(index))
	tw.tween_property(slot, "scale", Vector2.ONE, 0.5)
	tw.parallel().tween_property(slot, "modulate:a", 1.0, 0.28)
	tw.parallel().tween_property(slot, "pivot_offset", mid, 0.5)


func _on_slot_hover(slot: Control, on: bool) -> void:
	if slot == null or not slot.visible or _drop_glow:
		return
	var idx := int(slot.get_meta("slot_index", 0))
	var board_id := _slot_board_id[idx] if idx >= 0 and idx < FUNCTION_SLOT_COUNT else ""
	if board_id != "" and (_targetable_ids.has(board_id) or board_id == _chosen_board_id):
		return
	# HTML: rotate(0) translateY(-3px). Lift inside the wrap so the row stays put.
	ReadingRoom.lift_y(slot, -3.0 if on else 0.0, 0.24)
	if slot.has_meta("rot_tw"):
		var old: Tween = slot.get_meta("rot_tw")
		if old != null and old.is_valid():
			old.kill()
	var tw := slot.create_tween()
	tw.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(slot, "rotation", 0.0 if on else deg_to_rad(SLOT_TILT[idx]), 0.24)
	slot.set_meta("rot_tw", tw)
	slot.scale = Vector2.ONE


func _hurt_pop() -> void:
	if hp_label == null:
		return
	_hurt_gen += 1
	var gen := _hurt_gen
	_hurt_playing = true
	hp_label.pivot_offset = hp_label.size * 0.5 if hp_label.size.x > 1.0 else Vector2(26, 8)
	hp_label.scale = Vector2.ONE
	var tw := hp_label.create_tween()
	tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	# HTML hurtPop is 0.45s and peaks at scale 1.22 halfway through.
	tw.tween_property(hp_label, "scale", Vector2(1.22, 1.22), 0.22)
	tw.tween_property(hp_label, "scale", Vector2.ONE, 0.23)
	tw.tween_callback(func() -> void:
		if gen != _hurt_gen:
			return
		_hurt_playing = false
		_paint_hp_color()
	)


func set_drop_glow(on: bool) -> void:
	_drop_glow = on
	set_process(_wants_process())
	for index in range(FUNCTION_SLOT_COUNT):
		var slot := _slot_node(index)
		if slot == null:
			continue
		slot.rotation = 0.0 if on else deg_to_rad(SLOT_TILT[index])
		slot.queue_redraw()


func _can_drop_data(_at_position: Vector2, data: Variant) -> bool:
	if drop_zone == "":
		return false
	var host := get_tree().current_scene
	if host == null or not host.has_method("drop_zone_allows"):
		return false
	return bool(host.drop_zone_allows(drop_zone, data))


func _drop_data(_at_position: Vector2, data: Variant) -> void:
	var host := get_tree().current_scene
	if host != null and host.has_method("receive_card_drop"):
		host.receive_card_drop(drop_zone, data)


## Shown on a live plate whose formula the server just wiped for 0 HP.
func set_score_note(index: int, note: String) -> void:
	if index < 0 or index >= FUNCTION_SLOT_COUNT:
		return
	_score_notes[index] = note
	if _slot_expr[index] != "" or not _slot_active[index]:
		return
	var slot := _slot_node(index)
	if slot == null:
		return
	var expr_label := _expr_label(slot)
	if expr_label == null:
		return
	_ink_clear(expr_label)
	expr_label.text = note
	ReadingRoom.apply_label(expr_label, ReadingRoom.serif_italic(), 24, ReadingRoom.BRASS_2)


func plate_point() -> Vector2:
	return point_for_index(0)


func index_for_board(board_id: String) -> int:
	if board_id == "":
		return -1
	for index in range(FUNCTION_SLOT_COUNT):
		if _slot_board_id[index] == board_id:
			return index
	return -1


func point_for_index(index: int) -> Vector2:
	var slot := _slot_node(index)
	if slot == null or not slot.visible:
		return global_position
	return slot.get_global_rect().get_center()


func board_facts() -> Array:
	var out: Array = []
	for index in range(FUNCTION_SLOT_COUNT):
		if _slot_board_id[index] == "":
			continue
		out.append({
			"id": _slot_board_id[index],
			"expr": _slot_expr[index],
			"active": _slot_active[index],
			"index": index,
		})
	return out


## During construction an empty live plate is the editor. Placeholder is
## "x + y". Domain is not edited here — the board already has one.
func set_plate_editor(enabled: bool, pending: Dictionary, allow_destroyed: bool = false) -> void:
	for index in range(FUNCTION_SLOT_COUNT):
		var slot := _slot_node(index)
		if slot == null:
			continue
		var editor := _plate_editor(slot)
		var submit := _plate_submit(slot)
		var expr_label := _expr_label(slot)
		if editor == null or submit == null:
			continue
		var empty_live_board: bool = _slot_active[index] and _slot_expr[index] == ""
		var resurrectable_board: bool = allow_destroyed and not _slot_active[index]
		var show := (
			enabled
			and _slot_board_id[index] != ""
			and (empty_live_board or resurrectable_board)
		)
		var opening := show and not _editor_open[index]
		_editor_open[index] = show
		editor.visible = show
		submit.visible = show
		if expr_label != null:
			expr_label.visible = not show
		var domain_badge := _domain_badge(slot)
		var depth_badge := _depth_badge(slot)
		if show:
			if domain_badge != null:
				domain_badge.visible = false
			if depth_badge != null:
				depth_badge.visible = false
		if opening:
			editor.placeholder_text = "x + y"
			editor.text = ""
		submit.disabled = pending.has(_slot_board_id[index])


func arm_board_picks(board_ids: Array, chosen_id := "") -> void:
	_targetable_ids = board_ids.duplicate()
	_chosen_board_id = chosen_id
	set_process(_wants_process())
	for index in range(FUNCTION_SLOT_COUNT):
		var slot := _slot_node(index)
		var pick := _pick_button(index)
		if pick == null or slot == null:
			continue
		var board_id := _slot_board_id[index]
		var armed := board_id != "" and board_ids.has(board_id)
		var chosen := board_id != "" and board_id == chosen_id
		pick.visible = armed
		pick.text = ""
		pick.tooltip_text = _slot_expr[index] if armed else ""
		pick.mouse_default_cursor_shape = Control.CURSOR_CROSS if armed else Control.CURSOR_ARROW
		_arm_pick_overlay(pick, armed)
		_show_target_tag(slot, armed, chosen)
		if armed or chosen:
			ReadingRoom.lift_y(slot, -4.0, 0.18)
			if slot.has_meta("rot_tw"):
				var old: Tween = slot.get_meta("rot_tw")
				if old != null and old.is_valid():
					old.kill()
			var tw := slot.create_tween()
			tw.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
			tw.tween_property(slot, "rotation", 0.0, 0.18)
			slot.set_meta("rot_tw", tw)
		else:
			ReadingRoom.lift_y(slot, 0.0, 0.18)
			var rest := deg_to_rad(SLOT_TILT[index])
			if slot.has_meta("rot_tw"):
				var old_rest: Tween = slot.get_meta("rot_tw")
				if old_rest != null and old_rest.is_valid():
					old_rest.kill()
			var rest_tw := slot.create_tween()
			rest_tw.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
			rest_tw.tween_property(slot, "rotation", rest, 0.18)
			slot.set_meta("rot_tw", rest_tw)
		slot.queue_redraw()


func _arm_pick_overlay(pick: Button, armed: bool) -> void:
	pick.set_anchors_preset(Control.PRESET_FULL_RECT)
	pick.offset_left = 0
	pick.offset_top = 0
	pick.offset_right = 0
	pick.offset_bottom = 0
	pick.z_index = 6 if armed else 0
	var clear := StyleBoxEmpty.new()
	for state_name in ["normal", "hover", "pressed", "focus", "disabled"]:
		pick.add_theme_stylebox_override(state_name, clear)


func _show_target_tag(slot: Control, armed: bool, chosen: bool) -> void:
	var tag := slot.get_node_or_null("TargetTag") as Label
	if tag == null:
		tag = Label.new()
		tag.name = "TargetTag"
		tag.mouse_filter = Control.MOUSE_FILTER_IGNORE
		tag.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		tag.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		tag.z_index = 8
		slot.add_child(tag)
	tag.visible = armed or chosen
	if not tag.visible:
		return
	tag.text = "chosen" if chosen and not armed else "target"
	ReadingRoom.apply_label(
		tag,
		ReadingRoom.mono(),
		9,
		ReadingRoom.PLUM if chosen and not armed else ReadingRoom.BRASS
	)
	tag.add_theme_constant_override("letter_spacing", 2)
	tag.reset_size()
	var w := maxf(tag.get_minimum_size().x, 48.0)
	tag.size = Vector2(w, 14)
	tag.position = Vector2((slot.size.x - w) * 0.5, -22.0)


func show_letters(board_id: String, letters: Array) -> void:
	for index in range(FUNCTION_SLOT_COUNT):
		var row := _letter_row(index)
		if row == null:
			continue
		var mine := _slot_board_id[index] == board_id and board_id != ""
		row.visible = mine
		if not mine:
			continue
		var sig := ",".join(letters)
		if String(row.get_meta("sig", "")) == sig and row.get_child_count() == letters.size():
			continue
		row.set_meta("sig", sig)
		for child in row.get_children():
			row.remove_child(child)
			child.queue_free()
		for letter in letters:
			var button := Button.new()
			button.text = String(letter)
			button.custom_minimum_size = Vector2(32, 28)
			button.focus_mode = Control.FOCUS_NONE
			button.add_theme_font_override("font", ReadingRoom.serif_italic())
			button.add_theme_font_size_override("font_size", 14)
			button.add_theme_color_override("font_color", ReadingRoom.INK)
			button.add_theme_stylebox_override("normal", _letter_style())
			button.pressed.connect(_on_letter_pressed.bind(board_id, String(letter)))
			row.add_child(button)


func clear_picks() -> void:
	_targetable_ids = []
	_chosen_board_id = ""
	set_process(_wants_process())
	for index in range(FUNCTION_SLOT_COUNT):
		var pick := _pick_button(index)
		if pick != null:
			pick.visible = false
		var row := _letter_row(index)
		if row != null:
			row.visible = false
		var slot := _slot_node(index)
		if slot != null:
			_show_target_tag(slot, false, false)
			ReadingRoom.lift_y(slot, 0.0, 0.16)
			if slot.has_meta("rot_tw"):
				var old_rest: Tween = slot.get_meta("rot_tw")
				if old_rest != null and old_rest.is_valid():
					old_rest.kill()
			var rest_tw := slot.create_tween()
			rest_tw.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
			rest_tw.tween_property(slot, "rotation", deg_to_rad(SLOT_TILT[index]), 0.18)
			slot.set_meta("rot_tw", rest_tw)
			slot.queue_redraw()


func _install_plate_controls() -> void:
	for index in range(FUNCTION_SLOT_COUNT):
		var slot := _slot_node(index)
		if slot == null or _plate_editor(slot) != null:
			continue
		var host := _slot_inner(slot)
		var editor := LineEdit.new()
		editor.name = "PlateEditor"
		editor.placeholder_text = "x + y"
		editor.visible = false
		editor.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		editor.custom_minimum_size = Vector2(180, 44)
		editor.add_theme_font_override("font", ReadingRoom.serif_italic())
		editor.add_theme_font_size_override("font_size", 16)
		editor.add_theme_color_override("font_color", ReadingRoom.INK)
		editor.add_theme_stylebox_override("normal", _entry_style())
		editor.text_submitted.connect(_on_editor_submitted.bind(index))
		host.add_child(editor)

		var submit := Button.new()
		submit.name = "PlateSubmit"
		submit.text = "Submit"
		submit.visible = false
		submit.custom_minimum_size = Vector2(88, 44)
		submit.add_theme_font_override("font", ReadingRoom.sans())
		submit.add_theme_font_size_override("font_size", 14)
		submit.add_theme_color_override("font_color", ReadingRoom.INK)
		submit.add_theme_stylebox_override("normal", _submit_style())
		submit.add_theme_stylebox_override("hover", _submit_style(0.10))
		submit.add_theme_stylebox_override("pressed", _submit_style(-0.10))
		submit.focus_mode = Control.FOCUS_NONE
		submit.pressed.connect(_on_submit_pressed.bind(index))
		host.add_child(submit)

		var pick := Button.new()
		pick.name = "PlatePick"
		pick.visible = false
		pick.custom_minimum_size = Vector2(88, 28)
		pick.focus_mode = Control.FOCUS_NONE
		pick.add_theme_font_override("font", ReadingRoom.mono())
		pick.add_theme_font_size_override("font_size", 11)
		pick.add_theme_color_override("font_color", ReadingRoom.BRASS)
		pick.add_theme_stylebox_override("normal", _pick_style())
		pick.pressed.connect(_on_pick_pressed.bind(index))
		host.add_child(pick)

		var letters := HBoxContainer.new()
		letters.name = "LetterPick"
		letters.visible = false
		letters.add_theme_constant_override("separation", 4)
		host.add_child(letters)


func _on_submit_pressed(index: int) -> void:
	_emit_plate(index)


func _on_editor_submitted(_text: String, index: int) -> void:
	_emit_plate(index)


func _emit_plate(index: int) -> void:
	var slot := _slot_node(index)
	if slot == null:
		return
	var editor := _plate_editor(slot)
	var submit := _plate_submit(slot)
	if editor == null:
		return
	var expression := editor.text.strip_edges()
	var board_id := _slot_board_id[index]
	if expression == "" or board_id == "":
		return
	if submit != null:
		submit.disabled = true
	plate_submitted.emit(board_id, expression)


func _on_pick_pressed(index: int) -> void:
	var board_id := _slot_board_id[index]
	if board_id != "":
		plate_picked.emit(board_id)


func _on_letter_pressed(board_id: String, letter: String) -> void:
	letter_picked.emit(board_id, letter)


## Hiding only the paper leaves its lift wrap in the row. Empty wraps
## still take 296px, so one live board sits at the left of the felt.
func _set_slot_shown(slot: Control, shown: bool) -> void:
	if slot == null:
		return
	slot.visible = shown
	var parent := slot.get_parent() as Control
	if parent != null and bool(parent.get_meta("lift_wrap", false)):
		parent.visible = shown


func _slot_node(index: int) -> Control:
	if function_board_panel == null or index >= function_board_panel.get_child_count():
		return null
	var child := function_board_panel.get_child(index) as Control
	if child != null and bool(child.get_meta("lift_wrap", false)):
		for c in child.get_children():
			if c is Control and String(c.name) != "PaperStock" and String(c.name) != "WaxTape":
				return c as Control
	return child


func _find_in_slot(slot: Control, node_name: String) -> Node:
	if slot == null:
		return null
	var direct := slot.get_node_or_null(node_name)
	if direct != null:
		return direct
	return slot.find_child(node_name, true, false)


func _expr_label(slot: Control) -> Label:
	return _find_in_slot(slot, "ExprLabel") as Label


func _ink_sync(slot: Control, expr_label: Label, prev_expr: String, incoming: String) -> void:
	var beat = _ensure_ink_beat(slot, expr_label)
	if beat != null:
		beat.sync(prev_expr, incoming)


func _ink_clear(expr_label: Label) -> void:
	if expr_label == null:
		return
	var beat = expr_label.get_node_or_null("InkBeat")
	if beat != null:
		beat.clear()


func _ensure_ink_beat(slot: Control, expr_label: Label):
	if expr_label == null:
		return null
	var beat = expr_label.get_node_or_null("InkBeat")
	if beat == null:
		beat = _InkBeat.new()
		beat.attach(expr_label, slot)
	elif beat.has_method("attach"):
		beat.attach(expr_label, slot)
	return beat


func _domain_badge(slot: Control) -> Label:
	return _find_in_slot(slot, "DomainBadge") as Label


func _depth_badge(slot: Control) -> Label:
	return _find_in_slot(slot, "DepthBadge") as Label


func _stamp_label(slot: Control) -> Label:
	return _find_in_slot(slot, "StampLabel") as Label


func _vars_row(slot: Control) -> HBoxContainer:
	return _find_in_slot(slot, "VarsRow") as HBoxContainer


func _plate_editor(slot: Control) -> LineEdit:
	return _find_in_slot(slot, "PlateEditor") as LineEdit


func _plate_submit(slot: Control) -> Button:
	return _find_in_slot(slot, "PlateSubmit") as Button


func _pick_button(index: int) -> Button:
	var slot := _slot_node(index)
	if slot == null:
		return null
	return _find_in_slot(slot, "PlatePick") as Button


func _letter_row(index: int) -> HBoxContainer:
	var slot := _slot_node(index)
	if slot == null:
		return null
	return _find_in_slot(slot, "LetterPick") as HBoxContainer


func _submit_style(shade: float = 0.0) -> StyleBoxFlat:
	var sb := ReadingRoom.brass_button()
	if shade > 0.0:
		sb.bg_color = sb.bg_color.lightened(shade)
	elif shade < 0.0:
		sb.bg_color = sb.bg_color.darkened(-shade)
	sb.content_margin_left = 12
	sb.content_margin_right = 12
	sb.content_margin_top = 6
	sb.content_margin_bottom = 6
	return sb


func _entry_style() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = ReadingRoom.RECESS
	sb.set_corner_radius_all(3)
	sb.set_border_width_all(1)
	sb.border_color = Color(ReadingRoom.INK.r, ReadingRoom.INK.g, ReadingRoom.INK.b, 0.22)
	sb.content_margin_left = 8
	sb.content_margin_right = 8
	sb.content_margin_top = 4
	sb.content_margin_bottom = 4
	return sb


func _pick_style() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0, 0, 0, 0)
	sb.set_corner_radius_all(3)
	sb.set_border_width_all(1)
	sb.border_color = Color(ReadingRoom.BRASS.r, ReadingRoom.BRASS.g, ReadingRoom.BRASS.b, 0.75)
	sb.content_margin_left = 8
	sb.content_margin_right = 8
	sb.content_margin_top = 4
	sb.content_margin_bottom = 4
	return sb


func _letter_style() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = ReadingRoom.PAPER
	sb.set_corner_radius_all(2)
	sb.set_border_width_all(1)
	sb.border_color = Color(ReadingRoom.INK.r, ReadingRoom.INK.g, ReadingRoom.INK.b, 0.28)
	return sb
