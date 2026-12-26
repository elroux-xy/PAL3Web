"""Decode game textures in memory, retaining alpha and the original dimensions."""
from io import BytesIO

from PIL import Image

EXTENSIONS = (".dds", ".tga", ".bmp", ".jpg")


def decode(data):
    with Image.open(BytesIO(data), formats=("DDS", "TGA", "BMP", "JPEG")) as image:
        if image.width * image.height > 16_777_216:
            raise ValueError("贴图尺寸过大")
        image.load()
        return image.convert("RGBA")


def webp(image):
    # Keep RGB even under zero alpha. Use fast lossless mode on large atlases.
    output = BytesIO()
    method = 0 if image.width * image.height >= 1024**2 else 3
    image.save(output, "WEBP", lossless=True, exact=True, method=method)
    return output.getvalue()


def convert(data):
    with decode(data) as image:
        return webp(image)
