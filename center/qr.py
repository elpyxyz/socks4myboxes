"""Draws a text as a QR code, for a phone to read off the screen.

There are 40 sizes of QR codes with 4 levels of repair and 8 patterns each. This knows
only one of them, version 5 with level L and pattern 0, which is enough for a link.
"""

SIZE = 37  # squares from side to side
LONGEST = 106  # bytes
_DATA = 108  # bytes, with the start and the filling
_REPAIR = 26  # bytes, from which a reader works out what it could not see
# Which level and pattern this is, as the standard writes it.
_KIND = "111011111000100"


def squares(text: str) -> list[str]:
    """Return the rows from top to bottom, with 1 for a dark square and 0 for a light one."""
    raw = text.encode()
    if len(raw) > LONGEST:
        raise ValueError("That is too long for this QR code.")
    grid: list[list[int | None]] = [[None] * SIZE for _ in range(SIZE)]
    _draw_marks(grid)
    data = _filled(raw)
    bits = "".join(f"{byte:08b}" for byte in data + _repair(data))
    _draw_bits(grid, bits)
    return ["".join(map(str, row)) for row in grid]


def _filled(raw: bytes) -> bytes:
    """4 bits say that bytes follow and 8 how many. The rest is filled up."""
    bits = f"0100{len(raw):08b}" + "".join(f"{byte:08b}" for byte in raw) + "0000"
    data = int(bits, 2).to_bytes(len(bits) // 8)
    return (data + b"\xec\x11" * _DATA)[:_DATA]


def _repair(data: bytes) -> bytes:
    """The Reed-Solomon code of the data."""
    divisor = [1]
    root = 1
    for _ in range(_REPAIR):
        # Times (x - root). Minus and plus are the same here.
        longer = [*divisor, 0]
        for i, factor in enumerate(divisor):
            longer[i + 1] ^= _times(factor, root)
        divisor = longer
        root = _times(root, 2)
    rest = [*data, *[0] * _REPAIR]
    for i in range(len(data)):
        factor = rest[i]
        for j, other in enumerate(divisor):
            rest[i + j] ^= _times(factor, other)
    return bytes(rest[-_REPAIR:])


def _times(a: int, b: int) -> int:
    """In the field of 256 numbers that QR codes calculate in."""
    result = 0
    while b:
        if b & 1:
            result ^= a
        a <<= 1
        if a & 0x100:
            a ^= 0x11D
        b >>= 1
    return result


def _draw_marks(grid: list[list[int | None]]) -> None:
    """Everything that a reader finds its way by."""
    last = SIZE - 1
    for i in range(8, last - 7):
        grid[6][i] = grid[i][6] = 1 - i % 2
    # The three large marks with the light frame around each, and the small one.
    for row, column, reach in (
        (3, 3, 4),
        (3, last - 3, 4),
        (last - 3, 3, 4),
        (30, 30, 2),
    ):
        for y in range(max(row - reach, 0), min(row + reach, last) + 1):
            for x in range(max(column - reach, 0), min(column + reach, last) + 1):
                away = max(abs(y - row), abs(x - column))
                light = (2, 4) if reach == 4 else (1,)
                grid[y][x] = int(away not in light)
    # The kind stands there twice: around the first mark, and split between the others.
    around = [(8, x) for x in (0, 1, 2, 3, 4, 5, 7, 8)]
    around += [(y, 8) for y in (7, 5, 4, 3, 2, 1, 0)]
    split = [(last - i, 8) for i in range(7)] + [(8, last - 7 + i) for i in range(8)]
    for places in around, split:
        for (y, x), bit in zip(places, _KIND, strict=True):
            grid[y][x] = int(bit)
    grid[last - 7][8] = 1


def _draw_bits(grid: list[list[int | None]], bits: str) -> None:
    """In pairs of columns from the right, up and down in turn, wherever it is free."""
    waiting = iter(bits)
    upwards = True
    for right in (*range(SIZE - 1, 6, -2), 5, 3, 1):
        for y in range(SIZE - 1, -1, -1) if upwards else range(SIZE):
            for x in (right, right - 1):
                if grid[y][x] is None:
                    # The pattern turns every other one around, against large plain areas.
                    grid[y][x] = int(next(waiting, "0")) ^ ((y + x) % 2 == 0)
        upwards = not upwards
