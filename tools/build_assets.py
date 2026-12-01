"""Build the game's sprites from the custom texture pack.

Run from the project root:  python3 tools/build_assets.py
Reads _src/textures (the unzipped texture pack) and writes assets/.
"""
import os
import shutil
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
    """A small house: cobblestone roof, oak plank walls, log corners, door and windows."""
    cobble, planks, log = load('block/cobblestone.png'), load('block/oak_planks.png'), load('block/oak_log.png')
    h = Image.new('RGBA', (80, 80))
    for row, width in enumerate([1, 3, 5]):
        for c in range(width):
            h.alpha_composite(cobble, ((5 - width) * 8 + c * 16, row * 16))
    for c in range(5):
        for row in (3, 4):
            h.alpha_composite(log if c in (0, 4) else planks, (c * 16, row * 16))
    h.alpha_composite(load('block/oak_door_top.png'), (32, 48))
    h.alpha_composite(load('block/oak_door_bottom.png'), (32, 64))
    glass = load('block/glass.png')
    h.alpha_composite(glass, (16, 48))
    h.alpha_composite(glass, (48, 48))
    return h


def main():
    shutil.rmtree(OUT, ignore_errors=True)
    os.makedirs(OUT)

    skin = load('entity/villager/villager.png')
    biome = load('entity/villager/type/plains.png')
    job = load('entity/villager/profession/farmer.png')
    save(villager_front([skin, biome, job]), 'villager.png', 4)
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
    for name in ['hotbar', 'hotbar_selection']:
        save(load(f'gui/sprites/hud/{name}.png'), name + '.png', 2)

    print('built', len(os.listdir(OUT)), 'sprites in', OUT)


if __name__ == '__main__':
    main()
