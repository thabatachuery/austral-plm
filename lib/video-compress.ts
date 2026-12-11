// Reduz o vídeo gravado no celular antes de subir. O iPhone grava em 1080p/4K
// HEVC: 1 minuto dá 100–400 MB, que levava minutos para subir pelo 4G e passava
// do limite de 50 MB do Storage (o envio inteiro ia e no fim era recusado).
// Aqui o vídeo é regravado em H.264 com o lado maior em 1280 px e ~2 Mbps —
// 1 minuto fica em ~15 MB, nítido o bastante para ver caimento e medida.
//
// Usa WebCodecs pelo mediabunny (decodifica/codifica no hardware do aparelho,
// mais rápido que o tempo do vídeo). O áudio AAC do iPhone é copiado sem
// regravar. Carregado só quando há vídeo para enviar (import dinâmico), para
// não pesar na abertura da ficha.
//
// Devolve null quando não dá para reduzir (navegador sem WebCodecs, codec que o
// aparelho não abre…) — quem chama sobe o original.

const LADO_MAX = 1280;
const BITRATE = 2_000_000;
// Abaixo disso já sobe rápido; regravar só gastaria tempo e qualidade.
const REDUZIR_ACIMA_DE = 12 * 1048576;

export async function comprimirVideo(file: File, onProgresso?: (p: number) => void): Promise<File | null> {
  if (file.size <= REDUZIR_ACIMA_DE) return null;
  if (typeof window === "undefined" || typeof (window as any).VideoEncoder === "undefined" || typeof (window as any).VideoDecoder === "undefined") return null;
  try {
    const mb = await import("mediabunny");
    const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
    try {
      const output = new mb.Output({
        // moov no começo: o vídeo começa a tocar antes de baixar inteiro.
        format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
        target: new mb.BufferTarget(),
      });
      const conversion = await mb.Conversion.init({
        input, output,
        video: async (track) => {
          const w = await track.getDisplayWidth(), h = await track.getDisplayHeight();
          const escala = Math.min(1, LADO_MAX / Math.max(w, h));
          const par = (n: number) => Math.max(2, Math.round(n * escala / 2) * 2);
          return { width: par(w), height: par(h), fit: "fill", codec: "avc", bitrate: BITRATE, forceTranscode: true };
        },
      });
      // Sem a trilha de vídeo não adianta: sobe o original.
      if (!conversion.isValid || conversion.discardedTracks.some(d => d.track.isVideoTrack())) {
        console.warn("comprimirVideo: não dá para converter", conversion.discardedTracks.map(d => d.reason));
        return null;
      }
      if (onProgresso) conversion.onProgress = (p) => onProgresso(p);
      await conversion.execute();
      const buf = (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
      if (!buf || buf.byteLength === 0 || buf.byteLength >= file.size) return null;
      const nome = (file.name.replace(/\.[^.]+$/, "") || "video") + ".mp4";
      return new File([buf], nome, { type: "video/mp4" });
    } finally {
      input.dispose();
    }
  } catch (e) {
    console.warn("comprimirVideo falhou, subindo o original:", e);
    return null;
  }
}
