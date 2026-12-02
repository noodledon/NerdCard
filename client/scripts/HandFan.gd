## Fan layout for hand cards. Positions child CardButtons absolutely
## to match nerdicard-table-v3.html renderHand(): spread, droop, tilt.
extends Control
class_name HandFan


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	clip_contents = false
	resized.connect(_on_resized)
	child_entered_tree.connect(_on_child_tree)
	child_exiting_tree.connect(_on_child_tree)
	layout_cards()


func _notification(what: int) -> void:
	if what == NOTIFICATION_RESIZED:
		layout_cards()


func _on_resized() -> void:
	layout_cards()


func _on_child_tree(node: Node) -> void:
	if node.get_parent() != self:
		return
	layout_cards.call_deferred()


func layout_cards() -> void:
	if size.x < 8.0 or size.y < 80.0:
		return
	var cards: Array[Control] = []
	for node in get_children():
		var ctl := node as Control
		if ctl == null or not ctl.visible:
			continue
		cards.append(ctl)
	var n := cards.size()
	if n == 0:
		return
	var face: Vector2 = CardButton.FACE_SIZE
	var free := size.x
	# HTML renderHand: spread clamps to 46..100.
	var spread := clampf((free - 158.0) / float(maxi(1, n - 1)), 46.0, 100.0)
	var mid := float(n - 1) / 2.0
	for i in n:
		var card := cards[i]
		var off := float(i) - mid
		var x := off * spread
		var y := off * off * 1.5
		var lifted := false
		if card.has_method("is_lifted"):
			lifted = bool(card.call("is_lifted"))
		var picked := false
		if card.has_method("is_picked"):
			picked = bool(card.call("is_picked"))
		# HTML transform-origin is 50% 50%. Center pivot fans the tops apart
		# the way the prototype's rotate() does.
		card.pivot_offset = Vector2(face.x * 0.5, face.y * 0.5)
		# Sit on the rail floor. Hover lifts 34px; a staged card lifts 36px.
		var rest := Vector2(size.x * 0.5 + x - face.x * 0.5, size.y - face.y + y)
		var rise := -36.0 if picked else (-34.0 if lifted else 0.0)
		var target_pos := rest + Vector2(0, rise)
		var target_rot := 0.0 if lifted or picked else deg_to_rad(off * 1.4)
		var target_scale := Vector2(1.05, 1.05) if picked else (Vector2(1.055, 1.055) if lifted else Vector2.ONE)
		card.z_index = 80 if lifted else 20 + i
		card.size = face
		var deal := not card.has_meta("dealt")
		var shot := get_tree() != null and get_tree().current_scene != null \
			and String(get_tree().current_scene.scene_file_path).contains("screenshot")
		if shot:
			deal = false
			card.modulate.a = 1.0
		card.set_meta("dealt", true)
		_tween_fan_card(card, target_pos, target_rot, target_scale, deal, float(i) * 0.045)


func _tween_fan_card(
	card: Control,
	pos: Vector2,
	rot: float,
	sc: Vector2,
	deal := false,
	delay := 0.0
) -> void:
	var key := "fan_tw"
	if not deal and card.has_meta("dealing") and bool(card.get_meta("dealing")):
		return
	# Snapshots re-layout at 10 Hz. Reuse the in-flight tween when the
	# hover/play pose did not change, so the lift is not restarted.
	var sig := "%.1f,%.1f|%.3f|%.3f|%s" % [pos.x, pos.y, rot, sc.x, str(deal)]
	if String(card.get_meta("fan_sig", "")) == sig:
		return
	card.set_meta("fan_sig", sig)
	var old: Tween = null
	if card.has_meta(key):
		old = card.get_meta(key) as Tween
	if old != null and old.is_valid():
		old.kill()
	if deal:
		card.position = pos + Vector2(0.0, 66.0)
		card.rotation = rot
		card.scale = Vector2(0.92, 0.92)
		card.modulate.a = 0.0
		card.set_meta("dealing", true)
		var tw := card.create_tween()
		tw.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
		if delay > 0.0:
			tw.tween_interval(delay)
		tw.tween_property(card, "position", pos, 0.46)
		tw.parallel().tween_property(card, "scale", sc, 0.46)
		tw.parallel().tween_property(card, "rotation", rot, 0.46)
		tw.parallel().tween_property(card, "modulate:a", 1.0, 0.22)
		tw.tween_callback(func() -> void:
			if is_instance_valid(card):
				card.set_meta("dealing", false)
			if is_inside_tree():
				layout_cards()
		)
		card.set_meta(key, tw)
		return
	if card.position.distance_to(pos) < 0.8 and absf(card.rotation - rot) < 0.01 \
		and card.scale.distance_to(sc) < 0.01:
		card.position = pos
		card.rotation = rot
		card.scale = sc
		return
	var tw := card.create_tween()
	# HTML .card hover is 0.22s ease. Keep the same window.
	tw.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(card, "position", pos, 0.22)
	tw.parallel().tween_property(card, "rotation", rot, 0.22)
	tw.parallel().tween_property(card, "scale", sc, 0.22)
	card.set_meta(key, tw)
