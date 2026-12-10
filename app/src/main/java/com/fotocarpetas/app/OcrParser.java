package com.fotocarpetas.app;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Interpreta el texto leído (OCR) de dos tipos de foto:
 * - la hoja del ambiente: «CÓDIGO DEL AMBIENTE: A3-123» (+ UPSS, nombre del ambiente y claves de la tabla);
 * - la placa o sticker del equipo: «CÓDIGO: M-14» y «SERIE: 082.37 - 09».
 * Java puro (sin Android) para poder probarlo fuera del teléfono.
 */
final class OcrParser {

    private OcrParser() {}

    /** Una línea de texto con su rectángulo en la imagen (ya enderezada). */
    static final class Line {
        final String text;
        final int left, top, right, bottom;

        Line(String text, int left, int top, int right, int bottom) {
            this.text = text == null ? "" : text;
            this.left = left;
            this.top = top;
            this.right = right;
            this.bottom = bottom;
        }

        int cy() {
            return (top + bottom) / 2;
        }

        int h() {
            return Math.max(1, bottom - top);
        }
    }

    static final class Result {
        /** true = hoja del ambiente; false = placa del equipo. */
        boolean isSheet;
        String ambiente = "", ambienteNombre = "", upss = "";
        final List<String> claves = new ArrayList<>();
        String clave = "", serie = "";
        /** Texto completo reconstruido por filas (para mostrar si algo no se leyó). */
        String raw = "";

        int score() {
            if (isSheet) return ambiente.isEmpty() ? 0 : 2;
            return (clave.isEmpty() ? 0 : 1) + (serie.isEmpty() ? 0 : 1);
        }
    }

    // ---------- Patrones (sobre texto en mayúsculas y sin tildes) ----------

    private static final String CODIGO = "C[O0Q]D[I1L|!][GC6][O0Q]";
    private static final Pattern AMBIENTE_CODE = Pattern.compile(
            CODIGO + "\\s*(?:D[E3]\\s*L?\\s*)?AMB[I1L|]ENTE\\s*[:;.,]?\\s*"
                    + "([A-Z0-9](?:[A-Z0-9]|\\s*[.\\-–—]\\s*(?=[A-Z0-9]))*)");
    private static final Pattern AMBIENTE_NAME = Pattern.compile(
            "(?<![A-Z])AMB[I1L|]ENTE\\s*[:;]\\s*([^|:;]+?)\\s*(?:\\||" + CODIGO + "|PISO|$)");
    private static final Pattern UPSS = Pattern.compile("\\bU\\s*P\\s*S\\s*S?\\s*[:;]\\s*([^|:;]+?)\\s*(?:\\||AMB|$)");
    /** «CÓDIGO» de la placa: no seguido de «DEL AMBIENTE». */
    private static final Pattern CODE_LABEL = Pattern.compile(
            CODIGO + "(?!\\s*(?:D[E3]\\s*L?\\s*)?AMB)(?:\\s*(?:DEL)?\\s*(?:EQUIPO|BIEN|PATRIMONIAL))?");
    private static final Pattern SERIE_LABEL = Pattern.compile(
            "(?:N(?:RO|°|º|O)?\\.?\\s*(?:DE\\s*)?)?S[E3]R[I1L|][E3]\\b|\\bSERIAL\\b|\\bN\\s*/\\s*S\\b|\\bS\\s*/\\s*N\\b");
    /** Clave del equipo: letras + guion + número (M-14, D-301, E-130A). */
    private static final Pattern CLAVE = Pattern.compile(
            "(?<![A-Z0-9])([A-Z]{1,3})\\s*[-–—_]\\s*([0-9OIL|]{1,4})([A-Z]?)(?![A-Z0-9])");
    private static final Pattern CLAVE_STRICT = Pattern.compile("(?<![A-Z0-9.])([A-Z]{1,2})-(\\d{2,4}[A-Z]?)(?![A-Z0-9.\\-])");
    /** Valor de serie: bloques alfanuméricos unidos por separadores. */
    private static final Pattern SERIE_VALUE = Pattern.compile(
            "[A-Z0-9]+(?:\\s*[.\\-–—·•,_/]\\s*[A-Z0-9]+)*");
    /** Serie sin etiqueta: al menos tres grupos numéricos (082.37 - 09). */
    private static final Pattern SERIE_FALLBACK = Pattern.compile(
            "(?<![A-Z0-9.])[0-9O]{2,4}(?:\\s*[.\\-–—·•]\\s*[0-9O]{1,4}){2,}(?![0-9])");

    // ---------- Entrada principal ----------

    static Result parse(List<Line> lines) {
        List<String> rows = rows(lines);
        Result r = new Result();
        StringBuilder raw = new StringBuilder();
        for (String row : rows) raw.append(row).append('\n');
        r.raw = raw.toString().trim();

        List<String> up = new ArrayList<>();
        for (String row : rows) up.add(norm(row));

        // ¿Hoja del ambiente?
        for (int i = 0; i < up.size(); i++) {
            Matcher m = AMBIENTE_CODE.matcher(up.get(i));
            if (m.find()) {
                String code = cleanAmbiente(m.group(1));
                if (!code.isEmpty()) {
                    r.isSheet = true;
                    r.ambiente = code;
                    break;
                }
            }
        }
        if (r.isSheet) {
            for (int i = 0; i < up.size(); i++) {
                String u = up.get(i);
                if (r.ambienteNombre.isEmpty()) {
                    Matcher m = AMBIENTE_NAME.matcher(u);
                    if (m.find()) r.ambienteNombre = original(rows.get(i), u, m.start(1), m.end(1)).trim();
                }
                if (r.upss.isEmpty()) {
                    Matcher m = UPSS.matcher(u);
                    if (m.find()) r.upss = original(rows.get(i), u, m.start(1), m.end(1)).trim();
                }
            }
            LinkedHashSet<String> claves = new LinkedHashSet<>();
            for (String u : up) {
                if (AMBIENTE_CODE.matcher(u).find()) continue;
                Matcher m = CLAVE_STRICT.matcher(u);
                while (m.find()) claves.add(m.group(1) + "-" + m.group(2));
            }
            r.claves.addAll(claves);
            return r;
        }

        // Placa del equipo
        for (int i = 0; i < up.size() && r.clave.isEmpty(); i++) {
            Matcher lm = CODE_LABEL.matcher(up.get(i));
            if (!lm.find()) continue;
            String after = up.get(i).substring(lm.end());
            String c = findClave(after);
            if (c.isEmpty() && i + 1 < up.size() && stripLead(after).isEmpty()) c = findClave(up.get(i + 1));
            r.clave = c;
        }
        for (int i = 0; i < up.size() && r.serie.isEmpty(); i++) {
            Matcher lm = SERIE_LABEL.matcher(up.get(i));
            if (!lm.find()) continue;
            String after = stripLead(up.get(i).substring(lm.end()));
            if (after.isEmpty() && i + 1 < up.size()) after = stripLead(up.get(i + 1));
            Matcher vm = SERIE_VALUE.matcher(after);
            if (vm.find()) r.serie = cleanSerie(vm.group());
        }
        // Respaldos si no se leyó la etiqueta
        if (r.serie.isEmpty()) {
            for (String u : up) {
                Matcher m = SERIE_FALLBACK.matcher(u);
                if (m.find()) {
                    r.serie = cleanSerie(m.group());
                    break;
                }
            }
        }
        if (r.clave.isEmpty()) {
            for (String u : up) {
                Matcher m = CLAVE_STRICT.matcher(u);
                if (m.find()) {
                    r.clave = m.group(1) + "-" + m.group(2);
                    break;
                }
            }
        }
        return r;
    }

    // ---------- Filas: une las líneas que están a la misma altura ----------

    static List<String> rows(List<Line> lines) {
        List<Line> sorted = new ArrayList<>(lines);
        sorted.sort((a, b) -> Integer.compare(a.cy(), b.cy()));
        List<List<Line>> groups = new ArrayList<>();
        for (Line l : sorted) {
            if (l.text.trim().isEmpty()) continue;
            List<Line> best = null;
            for (List<Line> g : groups) {
                Line ref = g.get(0);
                int tol = (int) (0.55 * Math.max(ref.h(), l.h()));
                if (Math.abs(avgCy(g) - l.cy()) <= tol) {
                    best = g;
                    break;
                }
            }
            if (best == null) {
                best = new ArrayList<>();
                groups.add(best);
            }
            best.add(l);
        }
        List<String> out = new ArrayList<>();
        for (List<Line> g : groups) {
            g.sort((a, b) -> Integer.compare(a.left, b.left));
            StringBuilder sb = new StringBuilder();
            for (Line l : g) {
                if (sb.length() > 0) sb.append(' ');
                sb.append(l.text.trim());
            }
            out.add(sb.toString());
        }
        return out;
    }

    private static int avgCy(List<Line> g) {
        long s = 0;
        for (Line l : g) s += l.cy();
        return (int) (s / g.size());
    }

    // ---------- Limpieza ----------

    /** Mayúsculas y sin tildes (misma longitud que el texto original en mayúsculas). */
    static String norm(String s) {
        String up = s.toUpperCase(Locale.ROOT);
        StringBuilder sb = new StringBuilder(up.length());
        for (int i = 0; i < up.length(); i++) {
            char ch = up.charAt(i);
            String d = Normalizer.normalize(String.valueOf(ch), Normalizer.Form.NFD);
            char base = d.isEmpty() ? ch : d.charAt(0);
            sb.append(Character.isLetter(base) || base < 128 ? base : ch);
        }
        return sb.toString();
    }

    /** Recupera el texto original (con tildes) de un rango hallado en el texto normalizado. */
    private static String original(String row, String normRow, int start, int end) {
        String up = row.toUpperCase(Locale.ROOT);
        if (up.length() == normRow.length()) return up.substring(start, end);
        return normRow.substring(start, end);
    }

    private static String stripLead(String s) {
        return s.replaceFirst("^[\\s:;.,'\"=\\-–—>]+", "").trim();
    }

    private static String findClave(String s) {
        Matcher m = CLAVE.matcher(stripLead(s));
        if (!m.find()) return "";
        return m.group(1) + "-" + fixDigits(m.group(2)) + m.group(3);
    }

    /** Corrige confusiones típicas del lector en partes numéricas: O→0, I/L/|→1. */
    private static String fixDigits(String s) {
        return s.replace('O', '0').replace('I', '1').replace('L', '1').replace('|', '1');
    }

    private static String cleanAmbiente(String s) {
        String t = s.replaceAll("\\s+", "").replace('–', '-').replace('—', '-');
        if (t.length() > 1) t = t.charAt(0) + fixDigitsNear(t.substring(1));
        return t.replaceAll("[.\\-]+$", "");
    }

    /**
     * Serie: quita espacios y deja los grupos de números unidos por puntos,
     * como en «082.37 - 09» → «082.37.09».
     */
    static String cleanSerie(String s) {
        String t = s.replaceAll("\\s+", "");
        t = fixDigitsNear(t);
        // Solo las series totalmente numéricas se unen con puntos; las que tienen letras quedan tal cual.
        if (t.matches("[0-9]+(?:[.\\-–—·•,_][0-9]+)+")) t = t.replaceAll("[\\-–—·•,_]", ".");
        t = t.replaceAll("\\.{2,}", ".").replaceAll("^[.\\-/]+|[.\\-/]+$", "");
        return t;
    }

    /** O/I/L/| junto a dígitos o separadores se convierten en 0/1. */
    private static String fixDigitsNear(String s) {
        char[] c = s.toCharArray();
        for (int i = 0; i < c.length; i++) {
            if ("OIL|".indexOf(c[i]) < 0) continue;
            boolean prev = i > 0 && (Character.isDigit(c[i - 1]) || ".-".indexOf(c[i - 1]) >= 0);
            boolean next = i + 1 < c.length && (Character.isDigit(c[i + 1]) || ".-".indexOf(c[i + 1]) >= 0);
            boolean edgeNum = (i == 0 && next) || (i == c.length - 1 && prev);
            if ((prev && next) || edgeNum) c[i] = c[i] == 'O' ? '0' : '1';
        }
        return new String(c);
    }
}
