import "server-only";
// Pemeriksaan metadata video murni JS, dipakai hanya bila ffprobe tidak
// tersedia (Vercel). Membaca struktur container saja — tidak men-decode
// frame. Mengembalikan bentuk yang sama seperti keluaran ffprobe JSON
// yang dipakai sanitizeVideo, atau null bila tidak dapat dipastikan
// (pemanggil mengembalikan 503; standar validasi tidak diturunkan).
export type VideoProbe = {
  streams: Array<{
    codec_type: string;
    codec_name: string;
    width?: number;
    height?: number;
  }>;
  format: { format_name: string; duration: string };
};
const BMFF_CODECS: Record<string, string> = {
  avc1: "h264",
  avc3: "h264",
  hev1: "hevc",
  hvc1: "hevc",
  vp09: "vp9",
  av01: "av1",
};
function probeBmff(bytes: Buffer): VideoProbe | null {
  let duration = 0;
  const streams: VideoProbe["streams"] = [];
  const walk = (start: number, end: number, depth: number): boolean => {
    let offset = start;
    while (offset + 8 <= end) {
      let size = bytes.readUInt32BE(offset);
      const type = bytes.toString("ascii", offset + 4, offset + 8);
      let header = 8;
      if (size === 1) {
        if (offset + 16 > end) return false;
        size = Number(bytes.readBigUInt64BE(offset + 8));
        header = 16;
      } else if (size === 0) size = end - offset;
      if (size < header || offset + size > end) return false;
      const body = offset + header,
        bodyEnd = offset + size;
      if (type === "mvhd" && bodyEnd - body >= 20) {
        const version = bytes[body];
        const timescale =
          version === 1 ? bytes.readUInt32BE(body + 20) : bytes.readUInt32BE(body + 12);
        const units =
          version === 1 ? Number(bytes.readBigUInt64BE(body + 24)) : bytes.readUInt32BE(body + 16);
        if (timescale > 0) duration = units / timescale;
      } else if (type === "stsd" && bodyEnd - body >= 16) {
        const entryCount = bytes.readUInt32BE(body + 4);
        let entry = body + 8;
        for (let i = 0; i < entryCount && entry + 8 <= bodyEnd; i++) {
          const entrySize = bytes.readUInt32BE(entry);
          const codec = bytes.toString("ascii", entry + 4, entry + 8);
          if (entrySize < 8 || entry + entrySize > bodyEnd) return false;
          if (BMFF_CODECS[codec]) {
            // VisualSampleEntry: width/height di offset 32/34 dari awal entry.
            const width = entry + 36 <= bodyEnd ? bytes.readUInt16BE(entry + 32) : 0;
            const height = entry + 36 <= bodyEnd ? bytes.readUInt16BE(entry + 34) : 0;
            streams.push({ codec_type: "video", codec_name: BMFF_CODECS[codec], width, height });
          } else if (["mp4a", "ac-3", "ec-3", "Opus", "fLaC"].includes(codec))
            streams.push({ codec_type: "audio", codec_name: codec.toLowerCase() });
          entry += entrySize;
        }
      } else if (
        depth < 6 &&
        ["moov", "trak", "mdia", "minf", "stbl", "edts", "dinf"].includes(type)
      ) {
        if (!walk(body, bodyEnd, depth + 1)) return false;
      }
      offset += size;
    }
    return true;
  };
  if (!walk(0, bytes.length, 0) || !streams.length || !(duration > 0)) return null;
  return {
    streams,
    format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: String(duration) },
  };
}
// EBML: ID + vint size. Hanya elemen yang dibutuhkan yang dibaca.
const EBML_CODECS: Record<string, string> = {
  V_VP9: "vp9",
  V_AV1: "av1",
  "V_MPEG4/ISO/AVC": "h264",
  "V_MPEGH/ISO/HEVC": "hevc",
};
function readVint(bytes: Buffer, offset: number, keepMarker: boolean) {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 8 || offset + length > bytes.length) return null;
  let value = BigInt(keepMarker ? first : first & (0xff >> length));
  for (let i = 1; i < length; i++) value = (value << 8n) | BigInt(bytes[offset + i]);
  const unknown = !keepMarker && value === (1n << BigInt(7 * length)) - 1n;
  return { value, length, unknown };
}
function probeEbml(bytes: Buffer): VideoProbe | null {
  let docType = "",
    duration = 0,
    timecodeScale = 1000000;
  const streams: VideoProbe["streams"] = [];
  const walk = (start: number, end: number, depth: number): boolean => {
    let offset = start;
    while (offset < end) {
      const id = readVint(bytes, offset, true);
      if (!id) return false;
      const size = readVint(bytes, offset + id.length, false);
      if (!size) return false;
      const body = offset + id.length + size.length;
      const bodyEnd = size.unknown ? end : body + Number(size.value);
      if (bodyEnd > end || body > end) return false;
      const elementId = Number(id.value);
      if (elementId === 0x4282)
        docType = bytes.toString("ascii", body, bodyEnd); // DocType
      else if (elementId === 0x2ad7b1)
        timecodeScale = Number(BigInt("0x" + bytes.toString("hex", body, bodyEnd) || "0"));
      else if (elementId === 0x4489) {
        // Duration: float 4/8 byte dalam satuan TimecodeScale (ns).
        const raw = bodyEnd - body === 4 ? bytes.readFloatBE(body) : bytes.readDoubleBE(body);
        duration = (raw * timecodeScale) / 1e9;
      } else if (elementId === 0x86) {
        // CodecID di dalam TrackEntry; dimensi dibaca dari saudara Video.
        const codec = bytes.toString("ascii", body, bodyEnd);
        if (EBML_CODECS[codec])
          streams.push({ codec_type: "video", codec_name: EBML_CODECS[codec] });
        else if (codec.startsWith("A_")) streams.push({ codec_type: "audio", codec_name: codec });
        else if (codec.startsWith("V_")) streams.push({ codec_type: "video", codec_name: codec });
      } else if (elementId === 0xb0 || elementId === 0xba) {
        const video = streams.find((s) => s.codec_type === "video" && !s.width);
        const value = Number(BigInt("0x" + bytes.toString("hex", body, bodyEnd) || "0"));
        if (video) {
          if (elementId === 0xb0) video.width = value;
          else video.height = value;
        }
      } else if (
        depth < 8 &&
        [
          0x1a45dfa3, 0x18538067, 0x114d9b74, 0x1549a966, 0x1654ae6b, 0xae, 0xe0, 0x1f43b675,
        ].includes(elementId)
      ) {
        if (!walk(body, bodyEnd, depth + 1)) return false;
      }
      offset = bodyEnd;
      if (size.unknown) break;
    }
    return true;
  };
  if (!walk(0, bytes.length, 0)) return null;
  const video = streams.find((s) => s.codec_type === "video");
  if (!video || !video.width || !video.height || !(duration > 0)) return null;
  if (docType !== "webm" && docType !== "matroska") return null;
  return { streams, format: { format_name: docType, duration: String(duration) } };
}
export function probeVideoJs(bytes: Buffer, framing: "iso-bmff" | "ebml"): VideoProbe | null {
  try {
    return framing === "iso-bmff" ? probeBmff(bytes) : probeEbml(bytes);
  } catch {
    return null;
  }
}
