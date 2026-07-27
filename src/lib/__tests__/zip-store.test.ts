import { describe, expect, it } from "vitest";
import { buildStoredZip } from "@/lib/zip-store";

describe("buildStoredZip", () => {
  it("builds a valid stored archive with UTF-8 filenames", () => {
    const zip = buildStoredZip([
      { name: "xiaohongshu/copy.md", data: Buffer.from("# 标题\n正文", "utf8") },
      { name: "wechat-official/01-cover.jpg", data: Buffer.from([1, 2, 3, 4]) },
    ]);

    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.includes(Buffer.from("xiaohongshu/copy.md"))).toBe(true);
    expect(zip.includes(Buffer.from("wechat-official/01-cover.jpg"))).toBe(true);
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
    expect(zip.readUInt16LE(zip.length - 12)).toBe(2);
  });

  it("normalizes unsafe entry names", () => {
    const zip = buildStoredZip([{ name: "../manifest.json", data: Buffer.from("{}") }]);
    expect(zip.includes(Buffer.from("../manifest.json"))).toBe(false);
    expect(zip.includes(Buffer.from("manifest.json"))).toBe(true);
  });
});
