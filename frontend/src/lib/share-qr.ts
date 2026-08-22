/**
 * Generate a PNG data URL for the share link QR code.
 */
export async function buildShareQrDataUrl(shareUrl: string): Promise<string> {
  const QRCode = (await import("qrcode")).default;
  return QRCode.toDataURL(shareUrl, {
    errorCorrectionLevel: "M",
    margin: 2,
    width: 512,
    color: {
      dark: "#0a0a0b",
      light: "#ffffff",
    },
  });
}

export function downloadDataUrl(dataUrl: string, filename: string) {
  const anchor = document.createElement("a");
  anchor.href = dataUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
