package com.fotocarpetas.app;

import android.graphics.Bitmap;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.os.Handler;
import android.os.Looper;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * Lee el texto de una foto con ML Kit. El modelo va incluido dentro de la app:
 * funciona sin internet. Prueba las 4 orientaciones por si la placa está de lado.
 */
final class TextScanner {

    interface Callback {
        void onResult(OcrParser.Result result);

        void onError(String message);
    }

    private static final int[] ROTATIONS = {0, 90, 270, 180};
    private static final int MAX_SIDE = 2400;

    private TextScanner() {}

    static void read(final File photo, final Callback cb) {
        final Handler ui = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            TextRecognizer recognizer = null;
            Bitmap base = null;
            try {
                base = ImageLoader.decodeSampled(photo, 1600, 1600);
                if (base == null) throw new IllegalStateException("No se pudo abrir la foto");
                base = limit(base);
                recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                OcrParser.Result best = null;
                for (int rot : ROTATIONS) {
                    Bitmap b = rotate(base, rot);
                    Text text = Tasks.await(recognizer.process(InputImage.fromBitmap(b, 0)));
                    if (b != base) b.recycle();
                    OcrParser.Result r = OcrParser.parse(lines(text));
                    if (best == null || r.score() > best.score()) best = r;
                    if (best.score() >= 2) break;
                }
                final OcrParser.Result result = best;
                ui.post(() -> cb.onResult(result));
            } catch (Throwable e) {
                ui.post(() -> cb.onError("No se pudo leer el texto de la foto."));
            } finally {
                if (recognizer != null) {
                    try { recognizer.close(); } catch (Throwable ignored) { }
                }
                if (base != null) base.recycle();
            }
        }, "lector-texto").start();
    }

    private static List<OcrParser.Line> lines(Text text) {
        List<OcrParser.Line> out = new ArrayList<>();
        for (Text.TextBlock block : text.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                Rect r = line.getBoundingBox();
                if (r == null) continue;
                out.add(new OcrParser.Line(line.getText(), r.left, r.top, r.right, r.bottom));
            }
        }
        return out;
    }

    private static Bitmap limit(Bitmap b) {
        int max = Math.max(b.getWidth(), b.getHeight());
        if (max <= MAX_SIDE) return b;
        float s = MAX_SIDE / (float) max;
        Bitmap r = Bitmap.createScaledBitmap(b, Math.round(b.getWidth() * s), Math.round(b.getHeight() * s), true);
        if (r != b) b.recycle();
        return r;
    }

    private static Bitmap rotate(Bitmap b, int deg) {
        if (deg == 0) return b;
        Matrix m = new Matrix();
        m.postRotate(deg);
        return Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
    }
}
