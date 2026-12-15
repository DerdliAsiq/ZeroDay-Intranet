// Yalnız testlər üçün: PNG imzası və IHDR başlığı olan kiçik "şəkil". Piksel məlumatı yoxdur,
// çünki yoxlama yalnız imzanı, ölçünü və həcmi oxuyur.
export function fakePng(width = 256, height = 256, extraBytes = 0): Buffer {
  const u32 = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    u32(13),
    Buffer.from("IHDR"),
    u32(width),
    u32(height),
    Buffer.from([8, 6, 0, 0, 0]),
    u32(0),
    Buffer.alloc(extraBytes),
  ]);
}

export const pngDataUrl = (png: Buffer = fakePng()) =>
  `data:image/png;base64,${png.toString("base64")}`;
