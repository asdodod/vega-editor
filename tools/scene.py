"""Create an editable 3D composition with an actual video texture."""
import bpy,sys,math,os
from mathutils import Vector
movie,style,out,frames=sys.argv[-4:]
bpy.ops.wm.read_factory_settings(use_empty=True)
s=bpy.context.scene
s.render.engine="CYCLES"
s.cycles.samples=5
s.cycles.use_denoising=True
s.render.resolution_x=1280
s.render.resolution_y=720
s.render.resolution_percentage=100
s.render.fps=30
s.frame_start=1
s.frame_end=int(frames)
s.render.image_settings.file_format='PNG'
s.view_settings.view_transform='Standard'
s.world=bpy.data.worlds.new('Midnight')
s.world.color=(.025,.018,.056)
def aim(o,target=(0,0,0)):
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
def mat(name,col,metal=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    bs=m.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value=(*col,1)
    bs.inputs["Roughness"].default_value=.28
    bs.inputs["Metallic"].default_value=metal
    return m
def box(name,size,loc,material,bevel):
    bpy.ops.mesh.primitive_cube_add(location=loc)
    o=bpy.context.object
    o.name=name
    o.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.data.materials.append(material)
    mod=o.modifiers.new('Soft edges','BEVEL')
    mod.width=bevel
    mod.segments=8
    return o
bpy.ops.object.camera_add(location=(0,-10.5,1.3))
cam=bpy.context.object
s.camera=cam
cam.data.lens=47
aim(cam)
shell=mat('Titanium',(.09,.08,.15),.8)
accent=mat('Iris',(.21,.09,.8),.46)
floor=mat('Slate',(.032,.025,.06),.28)
box('Plinth',(50,50,.15),(0,0,-2.15),floor,.04)
box('Wall',(50,.2,24),(0,6,3),floor,.05)
for i,(p,color,power,sz) in enumerate([((-4,-3,6),(1,.86,.74),740,5),((4,2,3),(.5,.32,1),1450,3),((-4,3,0),(.13,.35,1),730,2)]):
    bpy.ops.object.light_add(type='AREA',location=p)
    l=bpy.context.object
    aim(l)
    l.data.energy=power
    l.data.color=color
    l.data.shape='DISK'
    l.data.size=sz
img=bpy.data.images.load(movie)
img.source='MOVIE'
ratio=img.size[0]/max(1,img.size[1])
h=min(3.22,5.65/max(.1,ratio))
w=h*ratio
panel=box('Vega • Display',(w+.18,.2,h+.18),(0,0,0),shell,.09)
bpy.ops.mesh.primitive_plane_add(location=(0,-.104,0),rotation=(math.pi/2,0,0))
plane=bpy.context.object
plane.name='Vega • Video'
plane.scale=(w/2,h/2,1)
plane.parent=panel
screen=mat("Movie",(1,1,1))
plane.data.materials.append(screen)
nodes=screen.node_tree.nodes
tex=nodes.new("ShaderNodeTexImage")
tex.image=img
tex.image_user.frame_duration=int(frames)
tex.image_user.use_auto_refresh=True
tex.location=(-550,70)
emit=nodes.new('ShaderNodeEmission')
emit.location=(-100,70)
screen.node_tree.links.new(tex.outputs['Color'],emit.inputs[0])
screen.node_tree.links.new(emit.outputs[0],nodes.get("Material Output").inputs[0])
if style=='orbit':
    for i in range(3):
        bpy.ops.mesh.primitive_torus_add(major_radius=3.1+i*.32,minor_radius=.045,location=(0,1.8,0),rotation=(1.24,.28,i*.29))
        bpy.context.object.data.materials.append(accent)
elif style=='stack':
    for i in range(1,5):
        p=box("Layer",(w+.21,.125,h+.2),(i*.18,.26*i,.045*i),accent if i%2 else shell,.06)
        p.parent=panel
else:
    for i in range(-6,7):
        box("Pillar",(.55,.55,3+math.cos(i)*1.8),(i*.82,3,-.6),accent,.12)
for t,angle,dist in [(1,-.48,12),(max(2,int(frames)//2),.12,9.9),(int(frames),.36,11)]:
    panel.rotation_euler=(.04,angle*.18,angle if style!='stack' else -angle)
    panel.keyframe_insert(data_path='rotation_euler',frame=t)
    cam.location=(angle*2,-dist,1.15+angle)
    aim(cam)
    cam.keyframe_insert(data_path='location',frame=t)
    cam.keyframe_insert(data_path='rotation_euler',frame=t)
s.frame_set(1)
s.render.filepath=os.path.join(os.path.dirname(out),'frame_')
for screen_ui in bpy.data.screens:
    for area in screen_ui.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.region_3d.view_perspective='CAMERA'
            area.spaces.active.shading.color_type='TEXTURE'
bpy.ops.wm.save_as_mainfile(filepath=out)
s.render.filepath=os.path.join(os.path.dirname(out),'preview.png')
bpy.ops.render.render(write_still=True)
