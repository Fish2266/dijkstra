"""Build the game's sprites from the custom texture pack.

Run from the project root:  python3 tools/build_assets.py
Reads _src/textures (the unzipped texture pack) and writes assets/.
"""
import os
from PIL import Image

SRC = '_src/textures'
OUT = 'assets'


def load(path):
    return Image.open(os.path.join(SRC, path)).convert('RGBA')


def crop(im, x, y, w, h):
    return im.crop((x, y, x + w, y + h))


def first_frame(im):
    """Animated textures are vertical strips of square frames; keep the first."""
    return im.crop((0, 0, im.width, im.width))


def tint(im, rgb):
    """Multiply a grayscale texture by a biome color (grass, leaves)."""
    r, g, b = rgb
    out = im.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            pr, pg, pb, pa = px[x, y]
            px[x, y] = (pr * r // 255, pg * g // 255, pb * b // 255, pa)
    return out


def save(im, name, scale=1):
    if scale != 1:
        im = im.resize((im.width * scale, im.height * scale), Image.NEAREST)
    im.save(os.path.join(OUT, name))


def villager_front(layers):
    """Front view of a villager, 16x31, arms folded across the chest.
    UV coordinates are the front faces of each box in the 64x64 villager skin."""
    s = Image.new('RGBA', (16, 31))

    def part(x, y, w, h, dx, dy):
        for layer in layers:
            s.alpha_composite(crop(layer, x, y, w, h), (dx, dy))

    part(4, 26, 4, 12, 4, 19)    # right leg
    part(4, 26, 4, 12, 8, 19)    # left leg
    part(22, 26, 8, 12, 4, 10)   # body
    part(6, 44, 8, 18, 4, 10)    # robe over body and legs
    part(48, 26, 4, 8, 0, 11)    # right arm, front face
    part(48, 26, 4, 8, 12, 11)   # left arm, front face
    part(44, 42, 8, 4, 4, 15)    # folded forearms bar across the chest
    part(8, 8, 8, 10, 4, 0)      # face
    part(26, 2, 2, 4, 7, 7)      # nose
    return s


def zombie_front(skin):
    """Front view of a zombie, 16x32, from the 64x64 player-layout skin."""
    s = Image.new('RGBA', (16, 32))
    leg, arm = crop(skin, 4, 20, 4, 12), crop(skin, 44, 20, 4, 12)
    s.alpha_composite(leg, (4, 20))
    s.alpha_composite(leg.transpose(Image.FLIP_LEFT_RIGHT), (8, 20))
    s.alpha_composite(crop(skin, 20, 20, 8, 12), (4, 8))   # body
    s.alpha_composite(arm, (0, 8))
    s.alpha_composite(arm.transpose(Image.FLIP_LEFT_RIGHT), (12, 8))
    s.alpha_composite(crop(skin, 8, 8, 8, 8), (4, 0))      # face
    s.alpha_composite(crop(skin, 40, 8, 8, 8), (4, 0))     # hat layer
    return s


def house():
    """A small house, 96x96: oak plank walls between log corners, a door and two windows, under a stepped
    cobblestone roof that overhangs the walls by half a block, and a brick chimney.
    Every texture is tiled on one 16px grid, so block seams line up across the whole house."""
    cobble, planks, log = load('block/cobblestone.png'), load('block/oak_planks.png'), load('block/oak_log.png')
    h = Image.new('RGBA', (96, 96))

    def tile(tex, x0, y0, x1, y1):
        for y in range(y0, y1):
            for x in range(x0, x1):
                h.putpixel((x, y), tex.getpixel((x % 16, y % 16)))

    def shade(x0, y0, x1, y1, f):
        for y in range(y0, y1):
            for x in range(x0, x1):
                r, g, b, a = h.getpixel((x, y))
                h.putpixel((x, y), (int(r * f), int(g * f), int(b * f), a))

    # Chimney first, so the roof covers its foot.
    tile(load('block/bricks.png'), 64, 6, 76, 30)
    shade(64, 6, 76, 8, 0.7)
    # Walls: three blocks tall (y 48-96), logs at the corners.
    tile(planks, 8, 48, 88, 96)
    tile(log, 8, 48, 24, 96)
    tile(log, 72, 48, 88, 96)
    # Windows: a dark room behind the glass.
    glass = load('block/glass.png')
    for x in (24, 56):
        h.paste((38, 44, 56, 255), (x + 1, 65, x + 15, 79))
        h.alpha_composite(glass, (x, 64))
    # Door, two blocks tall.
    h.alpha_composite(load('block/oak_door_top.png'), (40, 64))
    h.alpha_composite(load('block/oak_door_bottom.png'), (40, 80))
    # Roof: 6px steps, from 96 wide at the eaves to 16 wide at the ridge.
    for i, width in enumerate([96, 80, 64, 48, 32, 16]):
        x0, y0 = (96 - width) // 2, 42 - i * 6
        tile(cobble, x0, y0, x0 + width, y0 + 6)
        shade(x0, y0 + 4, x0 + width, y0 + 6, 0.72)        # each step's lip
        shade(x0, y0, x0 + 2, y0 + 4, 0.85)                # the step's left end
    shade(8, 48, 88, 51, 0.6)                              # shadow under the eaves
    return h


def main():
    # Clear old sprites only: assets/fonts is built separately by tools/build_font.py.
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith('.png'):
            os.remove(os.path.join(OUT, f))

    skin = load('entity/villager/villager.png')
    biome = load('entity/villager/type/plains.png')
    job = load('entity/villager/profession/farmer.png')
    villager = villager_front([skin, biome, job])
    save(villager, 'villager.png', 4)
    # Favicon: the villager's head (8x10 face with nose), centred on a transparent square, scaled with
    # whole-pixel steps so it stays crisp: 32px for browser tabs, 180px for phone home screens.
    head = Image.new('RGBA', (10, 10))
    head.alpha_composite(crop(villager, 4, 0, 8, 10), (1, 0))
    head.resize((30, 30), Image.NEAREST).crop((-1, -1, 31, 31)).save(os.path.join(OUT, 'favicon-32.png'))
    head.resize((170, 170), Image.NEAREST).crop((-5, -5, 175, 175)).save(os.path.join(OUT, 'favicon-180.png'))
    save(zombie_front(load('entity/zombie/zombie.png')), 'zombie.png', 4)
    save(crop(load('entity/skeleton/skeleton.png'), 8, 8, 8, 8), 'skeleton.png', 4)
    save(crop(load('entity/creeper/creeper.png'), 8, 8, 8, 8), 'creeper.png', 4)
    save(house(), 'house.png', 2)

    # Map ground and trail textures
    save(tint(load('block/grass_block_top.png'), (124, 189, 107)), 'grass.png')
    save(first_frame(load('block/lava_still.png')), 'lava.png', 2)

    # Blocks used for locations, trails and the planner. Output name drops _top/_side/_front.
    blocks = ['dirt_path_top', 'cobweb', 'cactus_side', 'tnt_side', 'torch', 'rail', 'gravel', 'oak_planks',
              'cobblestone', 'crafting_table_front', 'bookshelf', 'hay_block_side', 'oak_log', 'mossy_cobblestone',
              'sand', 'stone_bricks', 'composter_side', 'oak_leaves', 'sweet_berry_bush_stage3',
              'netherrack', 'soul_sand', 'sculk', 'powder_snow']
    for name in blocks:
        im = first_frame(load(f'block/{name}.png'))
        if name == 'oak_leaves':
            im = tint(im, (96, 168, 72))
        out = name.replace('_top', '').replace('_side', '').replace('_front', '')
        save(im, out + '.png', 2)

    for name in ['apple', 'bread', 'pumpkin_pie', 'golden_apple', 'nether_star', 'spyglass']:
        save(load(f'item/{name}.png'), name + '.png', 2)

    for name in ['full', 'container', 'absorbing_full']:
        save(load(f'gui/sprites/hud/heart/{name}.png'), f'heart_{name}.png', 3)
    # The torch texture is mostly empty space; crop to the torch itself for use as a small icon.
    save(crop(load('block/torch.png'), 6, 5, 4, 11), 'torch_icon.png', 4)
    for name in ['hotbar', 'hotbar_selection']:
        save(load(f'gui/sprites/hud/{name}.png'), name + '.png', 2)

    themed()
    print('built', len(os.listdir(OUT)), 'sprites in', OUT)


# ---------- level themes ----------
# Ground tiles are saved at 16px (the board scales them to 64px); trail tiles at 32px.
GROUNDS = ['coarse_dirt', 'podzol_top', 'moss_block', 'stone', 'netherrack', 'snow', 'sand', 'mud', 'red_sand',
           'prismarine', 'mycelium_top', 'cobbled_deepslate', 'crimson_nylium', 'warped_nylium', 'end_stone',
           'obsidian']
PATHS = ['gravel', 'cobblestone', 'soul_soil', 'packed_ice', 'cut_sandstone', 'mud_bricks', 'orange_terracotta',
         'dark_prismarine', 'dirt', 'deepslate_tiles', 'nether_bricks', 'basalt_top', 'end_stone_bricks',
         'polished_blackstone_bricks']
# Blocks for spots on the themed levels (saved at 32px like the other spot blocks).
SPOT_BLOCKS = ['spruce_planks', 'spruce_log', 'packed_ice', 'blue_ice', 'ice', 'calcite', 'tuff', 'barrel_side',
               'powder_snow', 'cut_sandstone', 'chiseled_sandstone', 'sandstone_top', 'red_sand', 'gold_block',
               'lapis_block', 'emerald_block', 'diamond_block', 'redstone_block', 'orange_terracotta', 'terracotta',
               'bone_block_side', 'mangrove_log', 'mud_bricks', 'mangrove_roots_top', 'slime_block', 'moss_block',
               'clay', 'mud', 'brown_mushroom_block', 'red_mushroom_block', 'mushroom_stem', 'jack_o_lantern',
               'acacia_log', 'target_side', 'cobblestone', 'prismarine_bricks', 'dark_prismarine', 'sea_lantern',
               'tube_coral_block', 'brain_coral_block', 'bubble_coral_block', 'fire_coral_block', 'horn_coral_block',
               'sponge', 'wet_sponge', 'dried_kelp_side', 'shroomlight', 'dirt', 'mycelium_top', 'beehive_front',
               'deepslate_tiles', 'sculk_catalyst_top', 'reinforced_deepslate_top',
               'cobbled_deepslate', 'chiseled_stone_bricks', 'lodestone_top', 'amethyst_block', 'end_portal_frame_top',
               'crimson_stem', 'nether_wart_block', 'crimson_nylium', 'nether_bricks', 'red_nether_bricks',
               'gilded_blackstone', 'blackstone', 'magma', 'glowstone', 'respawn_anchor_side0', 'crying_obsidian',
               'warped_stem', 'warped_wart_block', 'warped_nylium', 'basalt_top', 'soul_soil', 'end_stone_bricks',
               'purpur_block', 'chorus_flower', 'obsidian', 'dragon_egg', 'end_stone', 'quartz_block_top',
               'beacon', 'smooth_basalt', 'stone']
# Hazard faces: the front of each mob's head, with the extra model parts and overlay layers the game draws
# on top (snouts, noses, hats, glowing eyes). Each builder returns a small RGBA image; it is squared and saved.
def layered(skin, x, y, w, h, *overlays):
    """A head front plus same-UV overlay textures (eyes, outer layers)."""
    out = crop(load(skin), x, y, w, h)
    for o in overlays:
        out.alpha_composite(crop(load(o), x, y, w, h))
    return out


PIGLIN_EARS = False   # ears make the head 16px wide, so the face draws smaller; off for now


def piglin_face(ears=PIGLIN_EARS):
    t = load('entity/piglin/piglin.png')
    out = Image.new('RGBA', (16, 11))
    if ears:
        # Ears flop out and down from the sides of the head: each is a 3x5 strip of the ear's outer face,
        # sheared one pixel per column so it slants away from the head.
        for (u, v), x0, outward in [((39, 10), 0, -1), ((53, 10), 13, 1)]:
            ear = crop(t, u, v, 3, 5)
            for i in range(3):
                drop = (2 - i) if outward < 0 else i
                out.alpha_composite(crop(ear, i, 0, 1, 5), (x0 + i, 1 + drop))
    out.alpha_composite(crop(t, 8, 8, 10, 8), (3, 0))       # head front, 10x8
    out.alpha_composite(crop(t, 32, 2, 4, 4), (6, 4))       # snout, lower middle
    out.alpha_composite(crop(t, 3, 1, 1, 2), (5, 6))        # tusks either side of the snout
    out.alpha_composite(crop(t, 3, 5, 1, 2), (10, 6))
    return out


def witch_face():
    t = load('entity/witch/witch.png')
    out = Image.new('RGBA', (10, 14))
    # Hat crown (the tip is left off to keep the face big). It is 7px wide over a 10px brim, which can't
    # center, so its middle column (the gem) is doubled to make it 8px wide.
    crown = crop(t, 7, 83, 7, 4)
    wide = Image.new('RGBA', (8, 4))
    wide.alpha_composite(crop(crown, 0, 0, 4, 4), (0, 0))
    wide.alpha_composite(crop(crown, 3, 0, 4, 4), (4, 0))
    out.alpha_composite(wide, (1, 0))
    out.alpha_composite(crop(t, 8, 8, 8, 10), (1, 3))       # face, 8x10 (under the brim)
    out.alpha_composite(crop(t, 10, 74, 10, 2), (0, 3))     # brim
    out.alpha_composite(crop(t, 26, 2, 2, 4), (4, 9))       # nose
    return out


def slime_face():
    t = load('entity/slime/slime.png')
    out = Image.new('RGBA', (8, 8))
    out.alpha_composite(crop(t, 8, 8, 8, 8))                # translucent outer cube
    out.alpha_composite(crop(t, 6, 22, 6, 6), (1, 1))       # inner cube, drawn on top so the face reads at icon size
    out.alpha_composite(crop(t, 34, 2, 2, 2), (1, 2))       # eyes and mouth
    out.alpha_composite(crop(t, 34, 6, 2, 2), (5, 2))
    out.alpha_composite(crop(t, 33, 9, 1, 1), (4, 5))
    return out


FACES = {
    'husk': lambda: layered('entity/zombie/husk.png', 8, 8, 8, 8),
    'stray': lambda: layered('entity/skeleton/stray.png', 8, 8, 8, 8, 'entity/skeleton/stray_overlay.png'),
    'drowned': lambda: layered('entity/zombie/drowned.png', 8, 8, 8, 8, 'entity/zombie/drowned_outer_layer.png'),
    'wither_skeleton': lambda: layered('entity/skeleton/wither_skeleton.png', 8, 8, 8, 8),
    'enderman': lambda: layered('entity/enderman/enderman.png', 8, 8, 8, 8, 'entity/enderman/enderman_eyes.png'),
    'piglin': piglin_face,
    'spider': lambda: layered('entity/spider/spider.png', 40, 12, 8, 8, 'entity/spider/spider_eyes.png'),
    'slime': slime_face,
    'warden': lambda: layered('entity/warden/warden.png', 10, 42, 16, 16, 'entity/warden/warden_bioluminescent_layer.png'),
    'blaze': lambda: layered('entity/blaze/blaze.png', 8, 8, 8, 8),
    'witch': witch_face,
}
ITEMS = ['pufferfish', 'sweet_berries', 'glow_berries', 'cooked_cod', 'mushroom_stew', 'golden_carrot', 'chorus_fruit',
         'honey_bottle', 'cake']


ICON = 64      # head icons: content centered on a 64px square, so heads of every shape line up in a trail label
RIM = 4        # px of light rim around dark heads so they don't vanish on dark label backgrounds


def framed(im):
    """Scale a head by whole pixels and center it on an ICON square. Dark heads get a light rim."""
    im = im.crop(im.getbbox())
    k = (ICON - 2 * RIM - 2) // max(im.size)
    im = im.resize((im.width * k, im.height * k), Image.NEAREST)
    out = Image.new('RGBA', (ICON, ICON))
    pos = ((ICON - im.width) // 2, (ICON - im.height) // 2)
    if is_dark(im):
        a = im.getchannel('A').point(lambda v: 255 if v > 40 else 0)
        rim = Image.new('L', (ICON, ICON))
        for dx in range(-RIM, RIM + 1):
            for dy in range(-RIM, RIM + 1):
                if dx * dx + dy * dy <= RIM * RIM + 1:
                    rim.paste(255, (pos[0] + dx, pos[1] + dy), a)
        out.paste((205, 205, 215, 235), (0, 0), rim)
    out.alpha_composite(im, pos)
    return out


def is_dark(im):
    """True when the head's outer ring of pixels is largely near-black (enderman, wither skeleton, warden, spider, witch hat)."""
    px = im.load()
    a = im.getchannel('A')
    edge = [px[x, y] for x in range(im.width) for y in range(im.height) if px[x, y][3] > 40 and (
        x == 0 or y == 0 or x == im.width - 1 or y == im.height - 1 or
        min(a.getpixel((x + dx, y + dy)) if 0 <= x + dx < im.width and 0 <= y + dy < im.height else 0
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))) <= 40)]
    dark = sum(0.2126 * r + 0.7152 * g + 0.0722 * b < 60 for r, g, b, _ in edge)
    return dark >= 0.4 * len(edge)


def shrieker_top_view():
    """The sculk shrieker seen from above, as the whole model shows it: its sculk base, the inner plate set
    1px in from the edge, and the bone corners on top. (Its top texture alone is just the corners.)"""
    out = first_frame(load('block/sculk_shrieker_bottom.png')).copy()
    inner = first_frame(load('block/sculk_shrieker_inner_top.png'))
    out.alpha_composite(crop(inner, 1, 1, 14, 14), (1, 1))
    out.alpha_composite(first_frame(load('block/sculk_shrieker_top.png')))
    return out


def themed():
    for name in GROUNDS:
        save(first_frame(load(f'block/{name}.png')), 'ground_' + name.replace('_top', '') + '.png')
    for name in PATHS:
        save(first_frame(load(f'block/{name}.png')), 'path_' + name.replace('_top', '') + '.png', 2)
    for name in SPOT_BLOCKS:
        out = name.replace('_top', '').replace('_side0', '').replace('_side', '').replace('_front', '')
        save(first_frame(load(f'block/{name}.png')), out + '.png', 2)
    save(shrieker_top_view(), 'sculk_shrieker.png', 2)
    for name, build in FACES.items():
        save(framed(build()), name + '.png')
    for name in ITEMS:
        save(load(f'item/{name}.png'), name + '.png', 2)


if __name__ == '__main__':
    main()
