// Redimensiona imágenes fuera del hilo de la interfaz (sirve para fotos 4K/8K o de 20 MB+).
self.onmessage = async ({ data }) => {
  const { id, buf, w, h } = data;
  try {
    const src = await createImageBitmap(new Blob([buf]));
    // recorte tipo "Rellenar" (cover), igual que el modo de Windows
    const s = Math.max(w / src.width, h / src.height);
    const sw = w / s, sh = h / s;
    const sx = (src.width - sw) / 2, sy = (src.height - sh) / 2;
    const out = await createImageBitmap(src, sx, sy, sw, sh, {
      resizeWidth: w,
      resizeHeight: h,
      resizeQuality: 'high',
    });
    src.close();
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d').drawImage(out, 0, 0);
    out.close();
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    const ab = await blob.arrayBuffer();
    self.postMessage({ id, buf: ab }, [ab]);
  } catch (e) {
    self.postMessage({ id, error: String(e && e.message ? e.message : e) });
  }
};
