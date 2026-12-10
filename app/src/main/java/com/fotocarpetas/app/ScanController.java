package com.fotocarpetas.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.net.Uri;
import android.provider.MediaStore;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * «Escanear»: toma una foto de la hoja del ambiente o de la placa del equipo, lee el texto
 * (sin internet) y crea las carpetas Ambiente / Clave / Serie, guardando la foto donde corresponde.
 */
final class ScanController {

    interface Host {
        File currentFolder();

        void openFolder(File dir);

        void takePhotoHere();
    }

    static final int REQ_SCAN = 4;
    private static final String SCAN_DIR = ".escaneo";
    /** Archivo oculto que marca una carpeta como «ambiente» (para ubicar las placas siguientes). */
    private static final String MARKER = ".ambiente";
    static final String GENERALES = "Fotos generales";
    private static final String PREFS = "ajustes", K_SAVE_SHEET = "scan_guardar_hoja",
            K_SAVE_PLATE = "scan_guardar_placa", K_CAMERA = "scan_abrir_camara";

    private final Activity a;
    private final Host host;
    private final File root;
    /** Foto tomada para escanear, mientras la cámara está abierta. */
    File pending;

    ScanController(Activity a, Host host) {
        this.a = a;
        this.host = host;
        this.root = Storage.root(a);
    }

    private SharedPreferences prefs() {
        return a.getSharedPreferences(PREFS, Activity.MODE_PRIVATE);
    }

    /** Borra fotos de escaneo que quedaron sin usar. */
    void cleanup() {
        File[] fs = new File(root, SCAN_DIR).listFiles();
        if (fs == null) return;
        for (File f : fs) if (pending == null || !f.equals(pending)) f.delete();
    }

    // ---------- Cámara ----------

    void start() {
        File dir = new File(root, SCAN_DIR);
        if (!dir.exists() && !dir.mkdirs()) {
            Toast.makeText(a, "No se pudo preparar el escaneo", Toast.LENGTH_SHORT).show();
            return;
        }
        String ts = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date());
        File f = new File(dir, "ESCANEO_" + ts + ".jpg");
        Uri uri = PhotoProvider.uriFor(a, f);
        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        i.putExtra(MediaStore.EXTRA_OUTPUT, uri);
        i.setClipData(ClipData.newRawUri("escaneo", uri));
        i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        pending = f;
        try {
            a.startActivityForResult(i, REQ_SCAN);
            Toast.makeText(a, "Fotografía la hoja del ambiente o la placa del equipo, de cerca y con buena luz",
                    Toast.LENGTH_LONG).show();
        } catch (ActivityNotFoundException | SecurityException e) {
            pending = null;
            Toast.makeText(a, "No se encontró una app de cámara en el teléfono", Toast.LENGTH_LONG).show();
        }
    }

    void onResult(int resultCode) {
        final File photo = pending;
        pending = null;
        if (photo == null) return;
        if (resultCode != Activity.RESULT_OK || !photo.exists() || photo.length() == 0) {
            photo.delete();
            return;
        }
        final AlertDialog progress = progressDialog("Leyendo el texto de la foto…");
        TextScanner.read(photo, new TextScanner.Callback() {
            @Override
            public void onResult(OcrParser.Result r) {
                progress.dismiss();
                if (a.isFinishing()) return;
                if (r.isSheet) showSheet(r, photo);
                else showPlate(r, photo);
            }

            @Override
            public void onError(String message) {
                progress.dismiss();
                if (a.isFinishing()) return;
                Toast.makeText(a, message, Toast.LENGTH_LONG).show();
                showPlate(new OcrParser.Result(), photo);
            }
        });
    }

    // ---------- Hoja del ambiente ----------

    private void showSheet(final OcrParser.Result r, final File photo) {
        final File[] base = {sheetBase(host.currentFolder())};
        LinearLayout f = form();
        if (r.ambiente.isEmpty()) info(f, "No se encontró el código del ambiente en la foto. Escríbelo:");
        final EditText code = field(f, "Código del ambiente", r.ambiente);
        List<String> extra = new ArrayList<>();
        if (!r.ambienteNombre.isEmpty()) extra.add("Ambiente: " + r.ambienteNombre);
        if (!r.upss.isEmpty()) extra.add("UPSS: " + r.upss);
        if (!extra.isEmpty()) info(f, String.join("\n", extra));
        locationRow(f, "Se creará dentro de", base);

        final String upssName = r.upss.isEmpty() ? "" : "UPSS " + r.upss;
        CheckBox upssCb = null;
        if (!upssName.isEmpty() && !key(base[0].getName()).equals(key(upssName))) {
            upssCb = check(f, "Ponerlo dentro de la carpeta «" + upssName + "»", findChild(base[0], upssName) != null);
        }
        final CheckBox upssBox = upssCb;
        final CheckBox savePhoto = check(f, "Guardar esta foto en «" + GENERALES + "»",
                prefs().getBoolean(K_SAVE_SHEET, true));
        final CheckBox clavesBox = r.claves.isEmpty() ? null
                : check(f, "Crear también las carpetas de las claves de la tabla (" + r.claves.size() + "): "
                + String.join(", ", r.claves), false);
        rawSection(f, r.raw);

        final AlertDialog d = new AlertDialog.Builder(a)
                .setTitle("📋  Hoja del ambiente")
                .setView(scroll(f))
                .setPositiveButton("Crear carpeta", null)
                .setNeutralButton("Es una placa", null)
                .setNegativeButton("Cancelar", (x, w) -> photo.delete())
                .setOnCancelListener(x -> photo.delete())
                .create();
        d.setOnShowListener(x -> {
            d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
                String c = code.getText().toString().trim();
                String err = Storage.validateName(c);
                if (err != null) {
                    code.setError(err);
                    return;
                }
                File parent = base[0];
                if (upssBox != null && upssBox.isChecked()) {
                    File u = findChild(parent, upssName);
                    if (u == null) {
                        u = new File(parent, upssName);
                        if (!u.mkdirs()) {
                            Toast.makeText(a, "No se pudo crear la carpeta UPSS", Toast.LENGTH_SHORT).show();
                            return;
                        }
                    }
                    parent = u;
                }
                File amb = findChild(parent, c);
                boolean existed = amb != null;
                if (amb == null) {
                    amb = new File(parent, c);
                    if (!amb.mkdirs()) {
                        Toast.makeText(a, "No se pudo crear la carpeta", Toast.LENGTH_SHORT).show();
                        return;
                    }
                }
                mark(amb);
                if (clavesBox != null && clavesBox.isChecked()) {
                    for (String k : r.claves) if (findChild(amb, k) == null) new File(amb, k).mkdirs();
                }
                if (savePhoto.isChecked()) {
                    File g = findChild(amb, GENERALES);
                    if (g == null) {
                        g = new File(amb, GENERALES);
                        g.mkdirs();
                    }
                    keepPhoto(photo, g);
                } else {
                    photo.delete();
                }
                prefs().edit().putBoolean(K_SAVE_SHEET, savePhoto.isChecked()).apply();
                d.dismiss();
                host.openFolder(amb);
                Toast.makeText(a, existed ? "El ambiente «" + amb.getName() + "» ya existía: se abrió."
                        : "Ambiente «" + amb.getName() + "» creado.", Toast.LENGTH_LONG).show();
            });
            d.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v -> {
                d.setOnCancelListener(null);
                d.dismiss();
                OcrParser.Result plate = new OcrParser.Result();
                plate.raw = r.raw;
                showPlate(plate, photo);
            });
        });
        d.show();
    }

    // ---------- Placa del equipo ----------

    private void showPlate(final OcrParser.Result r, final File photo) {
        LinearLayout f = form();
        if (r.clave.isEmpty() && r.serie.isEmpty()) {
            info(f, "No se pudo leer la clave ni la serie. Escríbelas, o cancela y toma la foto más de cerca y con buena luz.");
        } else if (r.clave.isEmpty() || r.serie.isEmpty()) {
            info(f, "Revisa los datos: no se pudo leer " + (r.clave.isEmpty() ? "la clave." : "la serie."));
        } else {
            info(f, "Revisa que la clave y la serie estén bien leídas:");
        }
        final EditText clave = field(f, "Clave (código del equipo)", r.clave);
        final EditText serie = field(f, "Serie", r.serie);
        final File[] amb = {plateAmbiente(host.currentFolder(), r.clave)};
        final TextView preview = new TextView(a);
        final Runnable update = () -> preview.setText("Se creará:  " + pathLabel(amb[0]) + "  /  "
                + orDash(clave.getText().toString().trim()) + "  /  " + orDash(serie.getText().toString().trim()));
        locationRow(f, "Ambiente", amb, update);
        preview.setTextSize(13.5f);
        preview.setTypeface(Typeface.DEFAULT_BOLD);
        preview.setTextColor(MainActivity.PRIMARY);
        preview.setPadding(0, dp(10), 0, dp(4));
        f.addView(preview);
        TextWatcher tw = new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int st, int c, int af) { }
            @Override public void onTextChanged(CharSequence s, int st, int b, int c) { }
            @Override public void afterTextChanged(Editable e) { update.run(); }
        };
        clave.addTextChangedListener(tw);
        serie.addTextChangedListener(tw);
        update.run();

        final CheckBox savePhoto = check(f, "Guardar la foto de la placa en la carpeta de la serie",
                prefs().getBoolean(K_SAVE_PLATE, true));
        final CheckBox camera = check(f, "Luego abrir la cámara para fotografiar el equipo",
                prefs().getBoolean(K_CAMERA, true));
        rawSection(f, r.raw);

        final AlertDialog d = new AlertDialog.Builder(a)
                .setTitle("🏷️  Placa del equipo")
                .setView(scroll(f))
                .setPositiveButton("Crear carpetas", null)
                .setNeutralButton("Es una hoja", null)
                .setNegativeButton("Cancelar", (x, w) -> photo.delete())
                .setOnCancelListener(x -> photo.delete())
                .create();
        d.setOnShowListener(x -> {
            d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
                String c = clave.getText().toString().trim();
                String s = serie.getText().toString().trim();
                String e1 = Storage.validateName(c), e2 = Storage.validateName(s);
                if (e1 != null) {
                    clave.setError(e1);
                    return;
                }
                if (e2 != null) {
                    serie.setError(e2);
                    return;
                }
                File ambDir = amb[0];
                File claveDir = findChild(ambDir, c);
                if (claveDir == null) {
                    claveDir = new File(ambDir, c);
                    if (!claveDir.mkdirs()) {
                        Toast.makeText(a, "No se pudo crear la carpeta de la clave", Toast.LENGTH_SHORT).show();
                        return;
                    }
                }
                File serieDir = findChild(claveDir, s);
                boolean existed = serieDir != null;
                if (serieDir == null) {
                    serieDir = new File(claveDir, s);
                    if (!serieDir.mkdirs()) {
                        Toast.makeText(a, "No se pudo crear la carpeta de la serie", Toast.LENGTH_SHORT).show();
                        return;
                    }
                }
                mark(ambDir);
                if (savePhoto.isChecked()) keepPhoto(photo, serieDir);
                else photo.delete();
                prefs().edit().putBoolean(K_SAVE_PLATE, savePhoto.isChecked())
                        .putBoolean(K_CAMERA, camera.isChecked()).apply();
                d.dismiss();
                host.openFolder(serieDir);
                Toast.makeText(a, existed ? "La serie «" + serieDir.getName() + "» ya existía: se abrió."
                        : "Creado: " + claveDir.getName() + " / " + serieDir.getName(), Toast.LENGTH_LONG).show();
                if (camera.isChecked()) clave.postDelayed(host::takePhotoHere, 600);
            });
            d.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v -> {
                d.setOnCancelListener(null);
                d.dismiss();
                OcrParser.Result sheet = new OcrParser.Result();
                sheet.isSheet = true;
                sheet.raw = r.raw;
                showSheet(sheet, photo);
            });
        });
        d.show();
    }

    // ---------- Dónde crear ----------

    /** Carpeta donde se crea un ambiente nuevo: junto al ambiente actual, o en la carpeta abierta. */
    private File sheetBase(File current) {
        return sheetBase(root, current);
    }

    static File sheetBase(File root, File current) {
        File amb = ambienteOf(root, current, "");
        if (amb == null) return current;
        File p = amb.getParentFile();
        return p != null && Storage.isInside(root, p) ? p : root;
    }

    /** Ambiente para una placa: el ambiente donde estás (aunque estés dentro de una clave o serie). */
    private File plateAmbiente(File current, String clave) {
        return plateAmbiente(root, current, clave);
    }

    static File plateAmbiente(File root, File current, String clave) {
        File amb = ambienteOf(root, current, clave);
        return amb != null ? amb : current;
    }

    /** Busca hacia arriba la carpeta del ambiente; null si no hay indicios. */
    static File ambienteOf(File root, File current, String clave) {
        String ck = key(clave);
        for (File d = current; d != null && Storage.isInside(root, d) && !Storage.sameFile(d, root);
             d = d.getParentFile()) {
            if (new File(d, MARKER).exists()) return d;
            if (!ck.isEmpty() && key(d.getName()).equals(ck)) return inside(root, d.getParentFile());
            if (looksLikeClave(d.getName())) return inside(root, d.getParentFile());
            if (findChild(d, GENERALES) != null) return d;
            for (File c : Storage.listDirs(d)) if (looksLikeClave(c.getName())) return d;
        }
        return null;
    }

    private static File inside(File root, File d) {
        return d != null && Storage.isInside(root, d) ? d : root;
    }

    static boolean looksLikeClave(String name) {
        return OcrParser.norm(name).trim().matches("[A-Z]{1,3}\\s?-\\s?\\d{1,4}[A-Z]?");
    }

    /** Subcarpeta con ese nombre, sin importar mayúsculas, tildes ni espacios. */
    static File findChild(File dir, String name) {
        String k = key(name);
        for (File c : Storage.listDirs(dir)) if (key(c.getName()).equals(k)) return c;
        return null;
    }

    private static String key(String s) {
        return OcrParser.norm(s == null ? "" : s).replaceAll("\\s+", "");
    }

    private void mark(File amb) {
        if (Storage.sameFile(amb, root)) return;
        try {
            new File(amb, MARKER).createNewFile();
        } catch (IOException ignored) {
        }
    }

    /** Mueve la foto del escaneo a la carpeta con nombre IMG_fecha_hora.jpg. */
    private static void keepPhoto(File photo, File dir) {
        String n = photo.getName().replace("ESCANEO_", "IMG_");
        File target = Storage.uniqueTarget(dir, n, false);
        if (!photo.renameTo(target)) photo.delete();
    }

    private String pathLabel(File dir) {
        String rel = Storage.relPath(root, dir);
        return "Mis carpetas" + (rel.isEmpty() ? "" : " / " + rel.replace("/", " / "));
    }

    private static String orDash(String s) {
        return s.isEmpty() ? "…" : s;
    }

    // ---------- Piezas de interfaz ----------

    private int dp(float v) {
        return MainActivity.dp(a, v);
    }

    private LinearLayout form() {
        LinearLayout l = new LinearLayout(a);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(dp(22), dp(6), dp(22), dp(4));
        return l;
    }

    private ScrollView scroll(View v) {
        ScrollView s = new ScrollView(a);
        s.addView(v);
        return s;
    }

    private void label(LinearLayout f, String text) {
        TextView t = new TextView(a);
        t.setText(text);
        t.setTextSize(12.5f);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setTextColor(0xFF5D6B73);
        t.setPadding(0, dp(12), 0, 0);
        f.addView(t);
    }

    private EditText field(LinearLayout f, String label, String value) {
        label(f, label);
        EditText e = new EditText(a);
        e.setSingleLine(true);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
                | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        e.setTextSize(19);
        e.setTypeface(Typeface.DEFAULT_BOLD);
        e.setText(value);
        e.setSelection(e.getText().length());
        f.addView(e);
        return e;
    }

    private TextView info(LinearLayout f, String text) {
        TextView t = new TextView(a);
        t.setText(text);
        t.setTextSize(13.5f);
        t.setTextColor(0xFF4A5961);
        t.setPadding(0, dp(6), 0, 0);
        f.addView(t);
        return t;
    }

    private CheckBox check(LinearLayout f, String text, boolean on) {
        CheckBox c = new CheckBox(a);
        c.setText(text);
        c.setTextSize(14);
        c.setChecked(on);
        c.setPadding(dp(4), dp(6), 0, dp(6));
        f.addView(c);
        return c;
    }

    private void locationRow(LinearLayout f, String title, final File[] ref) {
        locationRow(f, title, ref, null);
    }

    /** «Dónde»: muestra la carpeta y permite cambiarla. */
    private void locationRow(LinearLayout f, String title, final File[] ref, final Runnable onChange) {
        label(f, title);
        LinearLayout row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        final TextView path = new TextView(a);
        path.setText(pathLabel(ref[0]));
        path.setTextSize(14.5f);
        path.setTextColor(0xFF1F2A30);
        row.addView(path, new LinearLayout.LayoutParams(0, -2, 1f));
        TextView change = new TextView(a);
        change.setText("Cambiar");
        change.setTextSize(14.5f);
        change.setTypeface(Typeface.DEFAULT_BOLD);
        change.setTextColor(MainActivity.PRIMARY);
        change.setPadding(dp(12), dp(8), dp(4), dp(8));
        change.setOnClickListener(v -> FolderPicker.show(a, "Elegir carpeta", "Elegir esta", ref[0], null,
                Collections.emptyList(), dest -> {
                    ref[0] = dest;
                    path.setText(pathLabel(dest));
                    if (onChange != null) onChange.run();
                }));
        row.addView(change);
        f.addView(row);
    }

    /** «Ver texto leído»: útil si algo no se reconoció, para copiarlo a mano. */
    private void rawSection(LinearLayout f, String raw) {
        if (raw == null || raw.trim().isEmpty()) return;
        final TextView toggle = new TextView(a);
        toggle.setText("Ver texto leído ▾");
        toggle.setTextSize(13);
        toggle.setTextColor(MainActivity.PRIMARY);
        toggle.setPadding(0, dp(10), 0, dp(4));
        final TextView body = new TextView(a);
        body.setText(raw);
        body.setTextSize(12.5f);
        body.setTextColor(0xFF4A5961);
        body.setTextIsSelectable(true);
        body.setTypeface(Typeface.MONOSPACE);
        body.setBackgroundColor(0xFFF1F4F5);
        body.setPadding(dp(8), dp(8), dp(8), dp(8));
        body.setVisibility(View.GONE);
        toggle.setOnClickListener(v -> {
            boolean show = body.getVisibility() != View.VISIBLE;
            body.setVisibility(show ? View.VISIBLE : View.GONE);
            toggle.setText(show ? "Ocultar texto leído ▴" : "Ver texto leído ▾");
        });
        f.addView(toggle);
        f.addView(body);
    }

    private AlertDialog progressDialog(String text) {
        LinearLayout l = new LinearLayout(a);
        l.setOrientation(LinearLayout.HORIZONTAL);
        l.setGravity(Gravity.CENTER_VERTICAL);
        l.setPadding(dp(24), dp(22), dp(24), dp(22));
        l.addView(new ProgressBar(a));
        TextView t = new TextView(a);
        t.setText(text);
        t.setTextSize(16);
        t.setPadding(dp(18), 0, 0, 0);
        l.addView(t);
        AlertDialog d = new AlertDialog.Builder(a).setView(l).setCancelable(false).create();
        d.show();
        return d;
    }
}
