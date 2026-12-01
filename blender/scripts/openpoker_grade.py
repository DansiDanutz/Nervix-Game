"""Golden-hour look for the casino trailer stills: low hard 3200 K sun, warm sky, haze, bloom, grade.

Render-time only (the GLB export does not carry world, volume or compositor settings):

  set_golden_sun(scene)    low (~14 deg) side sun, 3200 K, hard shadows, long shafts.
  set_golden_world(scene)  amber horizon to soft lilac zenith sky and a thin scattering haze so the
                           sun and lanterns throw visible shafts and glow pools.
  set_render_quality(scene) EEVEE ray-traced reflections / fast GI (warm bounce), volumetric
                           shadows, AgX Medium High Contrast.
  set_grade(scene)         compositor: bloom glare, then a lift/gamma/gain grade from magenta
                           shadows to amber highlights.
"""

import math

import bpy
from mathutils import Vector

SUN_NAME = "sun.openpoker"
SUN_COLOUR_3200K = (1.0, 0.70, 0.42)
SUN_ENERGY = 11.0
SUN_TRAVEL = Vector((0.78, 0.55, -0.27))       # from the front-left, ~15 deg above the horizon
SUN_ANGLE_DEG = 0.6                             # small disc -> hard shadow edges
SKY_HORIZON = (1.0, 0.64, 0.36)
SKY_ZENITH = (0.46, 0.56, 0.82)
SKY_STRENGTH = 0.85
HAZE_DENSITY = 0.016                            # indoor god-ray haze
HAZE_COLOUR = (1.0, 0.78, 0.55)
BLOOM_THRESHOLD = 0.9
BLOOM_STRENGTH = 0.4
VIEW_LOOK = "AgX - Medium High Contrast"       # contrast without Punchy's saturation push
FILL_NAME = "fill.salon_ceiling"
FILL_ENERGY = 30.0                              # was 260: shadows must read
LAMP_COLOUR_2700K = (1.0, 0.64, 0.36)
LAMP_GAIN = 1.4
WINDOW_MATERIAL = "oc_window_warm"
GRADE_LIFT = (1.0, 0.98, 1.01, 1.0)
GRADE_GAMMA = (1.02, 1.0, 0.97, 1.0)
GRADE_GAIN = (1.05, 1.0, 0.92, 1.0)             # warm, not orange, highlights


def set_golden_sun(scene):
    sun = scene.objects.get(SUN_NAME)
    if sun is None:
        raise RuntimeError(f"{SUN_NAME} is missing; rebuild the slice")
    sun.data.color = SUN_COLOUR_3200K
    sun.data.energy = SUN_ENERGY
    sun.data.angle = math.radians(SUN_ANGLE_DEG)
    sun.data.use_shadow = True
    travel = SUN_TRAVEL.normalized()
    sun.rotation_euler = Vector((0.0, 0.0, -1.0)).rotation_difference(travel).to_euler()
    return sun


def _sky_nodes(nt):
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.5      # generated z: 0.5 is the horizon, 1 the zenith
    ramp.color_ramp.elements[0].color = (*SKY_HORIZON, 1.0)
    ramp.color_ramp.elements[1].position = 0.64
    ramp.color_ramp.elements[1].color = (*SKY_ZENITH, 1.0)
    nt.links.new(coord.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    return ramp


def set_golden_world(scene, haze=True, density=HAZE_DENSITY):
    world = scene.world or bpy.data.worlds.new("NervixWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = SKY_STRENGTH
    nt.links.new(_sky_nodes(nt).outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    if haze:
        vol = nt.nodes.new("ShaderNodeVolumeScatter")
        vol.inputs["Density"].default_value = density
        vol.inputs["Color"].default_value = (*HAZE_COLOUR, 1.0)
        vol.inputs["Anisotropy"].default_value = 0.55
        nt.links.new(vol.outputs["Volume"], out.inputs["Volume"])
    return world


def set_render_quality(scene):
    ee = scene.eevee
    ee.use_raytracing = True
    ee.ray_tracing_method = "SCREEN"
    ee.use_fast_gi = True
    ee.use_shadows = True
    ee.use_volumetric_shadows = True
    ee.volumetric_end = 60.0
    ee.volumetric_tile_size = "4"
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = VIEW_LOOK
    except TypeError:
        scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0


def set_exposure(scene, stops):
    """Per-shot exposure: interiors open up ~1.5 stops for the bright golden-hour salon."""
    scene.view_settings.exposure = stops


def _colour_input(node, name):
    return next(i for i in node.inputs if i.name == name and i.type == "RGBA")


def _grade_tree():
    tree = bpy.data.node_groups.new("casino_golden_grade", "CompositorNodeTree")
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    rl = tree.nodes.new("CompositorNodeRLayers")
    glare = tree.nodes.new("CompositorNodeGlare")
    glare.inputs["Type"].default_value = "Bloom"
    glare.inputs["Quality"].default_value = "High"
    glare.inputs["Threshold"].default_value = BLOOM_THRESHOLD
    glare.inputs["Strength"].default_value = BLOOM_STRENGTH
    glare.inputs["Size"].default_value = 0.8
    cb = tree.nodes.new("CompositorNodeColorBalance")
    _colour_input(cb, "Lift").default_value = GRADE_LIFT
    _colour_input(cb, "Gamma").default_value = GRADE_GAMMA
    _colour_input(cb, "Gain").default_value = GRADE_GAIN
    out = tree.nodes.new("NodeGroupOutput")
    tree.links.new(rl.outputs["Image"], glare.inputs["Image"])
    tree.links.new(glare.outputs["Image"], cb.inputs["Image"])
    tree.links.new(cb.outputs["Image"], out.inputs[0])
    return tree


def set_grade(scene):
    scene.compositing_node_group = _grade_tree()
    scene.render.use_compositing = True


def set_practical_lights(scene):
    """Dim the shadowless ceiling fill; lamps get shadows and a 2700 K tint; panes let the sun in."""
    for ob in scene.objects:
        if ob.type == "LIGHT" and ob.name == FILL_NAME:
            ob.data.energy = FILL_ENERGY
        elif ob.type == "LIGHT" and ob.get("nervix_salon_light"):
            ob.data.use_shadow = True
            ob.data.color = LAMP_COLOUR_2700K
            ob.data.energy *= LAMP_GAIN
        elif ob.type == "MESH" and any(s.material and s.material.name.startswith(WINDOW_MATERIAL)
                                       for s in ob.material_slots):
            ob.visible_shadow = False


def apply_golden_hour(scene):
    set_golden_sun(scene)
    set_practical_lights(scene)
    set_golden_world(scene)
    set_render_quality(scene)
    set_grade(scene)
