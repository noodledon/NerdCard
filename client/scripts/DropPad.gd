## Drop target for a dragged hand card.
##
## Attached at runtime to panels that do not already have a script
## (the Anchor slot and the defense banner). The match script decides
## whether this zone can take the card.
extends Control

var zone_name: String = ""


func _can_drop_data(_at_position: Vector2, data: Variant) -> bool:
	var host := get_tree().current_scene
	if host == null or not host.has_method("drop_zone_allows"):
		return false
	return bool(host.drop_zone_allows(zone_name, data))


func _drop_data(_at_position: Vector2, data: Variant) -> void:
	var host := get_tree().current_scene
	if host != null and host.has_method("receive_card_drop"):
		host.receive_card_drop(zone_name, data)
