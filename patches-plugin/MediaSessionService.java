package io.github.jofr.capacitor.mediasessionplugin;

import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.IBinder;
import android.os.Binder;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.provider.Settings;

import androidx.core.app.NotificationCompat;
import androidx.media.session.MediaButtonReceiver;
import androidx.media.app.NotificationCompat.MediaStyle;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

// ═══════════════════════════════════════════════════════════
// 🔧 VERSIÓN PARCHETEADA (WinTrack r16) — dos bugs upstream:
//
// 1) ForegroundServiceDidNotStartInTimeException (issue #24):
//    el original llama startForeground() recién en
//    connectAndInitialize(), que corre DESPUÉS del bind. Si el
//    bind tarda (o el plugin aún no mandó metadata), Android da
//    5 segundos desde startForegroundService() y si no vio
//    startForeground() MATA la app (RemoteServiceException).
//    FIX: onCreate() llama startForeground() INMEDIATAMENTE con
//    una notificación mínima; la rica se arma después igual.
//
// 2) NPEs de actualización (issues #14/#19 + PR #22 upstream):
//    update() y onStartCommand() tocan campos null antes de la
//    conexión (mediaSession, playbackStateBuilder,
//    notificationManager…). FIX: guards en todos lados.
// ═══════════════════════════════════════════════════════════

public class MediaSessionService extends Service {
    private static final String TAG = "MediaSessionService";

    private MediaSessionCompat mediaSession;
    private PlaybackStateCompat.Builder playbackStateBuilder;
    private MediaMetadataCompat.Builder mediaMetadataBuilder;
    private NotificationManager notificationManager;
    private NotificationCompat.Builder notificationBuilder;
    private MediaStyle notificationStyle;
    private final Map<String, NotificationCompat.Action> notificationActions = new HashMap<>();
    private final Map<String, Long> playbackStateActions = new HashMap<>();
    private final String[] possibleActions = {"previoustrack", "seekbackward", "play", "pause", "seekforward", "nexttrack", "seekto", "stop"};
    final Set<String> possibleCompactViewActions = new HashSet<>(Arrays.asList("previoustrack", "play", "pause", "nexttrack", "stop"));
    private static final int NOTIFICATION_ID = 1;
    private static final String CHANNEL_ID = "playback";

    private int playbackState = PlaybackStateCompat.STATE_NONE;
    private String title = "";
    private String artist = "";
    private String album = "";
    private Bitmap artwork = null;
    private long duration = 0;
    private long position = 0;
    private float playbackSpeed = 1.0F;

    private boolean possibleActionsUpdate = true;
    private boolean playbackStateUpdate = false;
    private boolean mediaMetadataUpdate = false;
    private boolean notificationUpdate = false;

    // 🫧 r19 — BURBUJA FLOTANTE (mecanismo PowerTrack v1.0.8): la
    // bolita ♪ verde que flota SOBRE otras apps mientras suena,
    // arrastrable, al tocarla abre WinTrack. Requiere el permiso
    // especial «Mostrar sobre otras apps» (SYSTEM_ALERT_WINDOW).
    private View burbuja = null;
    private int burbujaX = -1;
    private int burbujaY = -1;
    private boolean burbujaDeseada = false;

    // 🎛️ r20/r21 — MINI REPRODUCTOR: al tocar la burbujita se
    // despliega una pastilla con ◀◀ ▶/❚❚ ▶▶, título/artista,
    // 🔀 aleatorio, 🔁 repetir y volumen −/+. Los botones usan
    // los MISMOS handlers JS que la notificación (actionCallback).
    // La bolita dibuja barras de EQ animadas mientras suena y ♪
    // quieta en pausa. r21: pausar YA NO esconde la burbuja, y
    // NUNCA abre la app (el tap es solo del panel).
    private View panel = null;
    private TextView panelTitulo = null;
    private TextView panelArtista = null;
    private TextView panelBotonPlay = null;
    private TextView panelBotonAleatorio = null;
    private TextView panelBotonRepetir = null;
    private TextView panelTextoVolumen = null;
    private int volumenActual = -1;
    private boolean modoAleatorio = false;
    private String modoRepetir = "off";
    /** 🎲 r22 — fila EQ del panel: preset activo + lista que manda el JS. */
    private String presetEq = "";
    private final java.util.List<String> presetsEq = new java.util.ArrayList<>();
    private TextView panelTextoEq = null;
    /** r21: el UP que abre/cierra el panel también dispara un
     * ACTION_OUTSIDE → sin esta guarda, el mismo toque contaría
     * doble (guerra de toggles). */
    private boolean tapCerroPanel = false;
    private final Runnable limpiarTapCerro = new Runnable() {
        @Override public void run() { tapCerroPanel = false; }
    };
    private final android.os.Handler hiloPrincipal = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable cerrarPanelAuto = new Runnable() {
        @Override public void run() { ocultarPanel(); }
    };

    private MediaSessionPlugin plugin;
    private MediaSessionCallback callback;

    private final IBinder binder = new LocalBinder();

    public final class LocalBinder extends Binder {
        MediaSessionService getService() {
            return MediaSessionService.this;
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return binder;
    }

    @Override
    public boolean onUnbind(Intent intent) {
        this.destroy();
        return super.onUnbind(intent);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        // 🔧 FIX #24: startForeground INMEDIATO con lo mínimo — Android
        // da ~5s desde startForegroundService(); si no vio startForeground()
        // a tiempo, mata la app con RemoteServiceException. El original
        // lo llamaba recién al conectar (bind asíncrono) — acá ya
        // cumplimos el contrato ANTES de cualquier otra cosa.
        try {
            notificationManager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Playback", NotificationManager.IMPORTANCE_LOW);
                notificationManager.createNotificationChannel(channel);
            }
            NotificationCompat.Builder min = new NotificationCompat.Builder(this, CHANNEL_ID)
                    .setSmallIcon(android.R.drawable.ic_media_play)
                    .setContentTitle("WinTrack")
                    .setContentText("Preparando…")
                    .setOngoing(true)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIFICATION_ID, min.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, min.build());
            }
        } catch (Exception e) {
            // nunca dejar que el arranque del servicio tumba la app
            Log.w(TAG, "startForeground mínimo falló (el sistema decidirá): " + e);
        }
    }

    public void connectAndInitialize(MediaSessionPlugin plugin, Intent intent) {
        this.plugin = plugin;

        mediaSession = new MediaSessionCompat(this, "WebViewMediaSession");
        mediaSession.setCallback(new MediaSessionCallback(plugin));
        mediaSession.setActive(true);

        playbackStateBuilder = new PlaybackStateCompat.Builder()
                .setActions(PlaybackStateCompat.ACTION_PLAY)
                .setState(PlaybackStateCompat.STATE_PAUSED, position, playbackSpeed);
        mediaSession.setPlaybackState(playbackStateBuilder.build());

        mediaMetadataBuilder = new MediaMetadataCompat.Builder()
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, duration);
        mediaSession.setMetadata(mediaMetadataBuilder.build());

        if (notificationManager == null) {
            notificationManager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notificationManager != null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Playback", NotificationManager.IMPORTANCE_LOW);
            notificationManager.createNotificationChannel(channel);
        }

        notificationStyle = new MediaStyle().setMediaSession(mediaSession.getSessionToken());
        notificationBuilder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setStyle(notificationStyle)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentIntent(PendingIntent.getActivity(getApplicationContext(), 0, intent, PendingIntent.FLAG_IMMUTABLE))
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        notificationActions.put("play", new NotificationCompat.Action(
                android.R.drawable.ic_media_play, "Play", MediaButtonReceiver.buildMediaButtonPendingIntent(this, (PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_PLAY))
        ));
        notificationActions.put("pause", new NotificationCompat.Action(
                android.R.drawable.ic_media_pause, "Pause", MediaButtonReceiver.buildMediaButtonPendingIntent(this, (PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_PAUSE))
        ));
        notificationActions.put("seekbackward", new NotificationCompat.Action(
                android.R.drawable.ic_media_rew, "Rebobinar", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_REWIND)
        ));
        notificationActions.put("seekforward", new NotificationCompat.Action(
                android.R.drawable.ic_media_ff, "Adelantar", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_FAST_FORWARD)
        ));
        notificationActions.put("previoustrack", new NotificationCompat.Action(
                android.R.drawable.ic_media_previous, "Anterior", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS)
        ));
        notificationActions.put("nexttrack", new NotificationCompat.Action(
                android.R.drawable.ic_media_next, "Siguiente", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_SKIP_TO_NEXT)
        ));
        notificationActions.put("stop", new NotificationCompat.Action(
                android.R.drawable.ic_delete, "Stop", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_STOP)
        ));

        playbackStateActions.put("previoustrack", PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS);
        playbackStateActions.put("seekbackward", PlaybackStateCompat.ACTION_REWIND);
        playbackStateActions.put("play", (PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_PLAY));
        playbackStateActions.put("pause", (PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_PAUSE));
        playbackStateActions.put("seekforward", PlaybackStateCompat.ACTION_FAST_FORWARD);
        playbackStateActions.put("nexttrack", PlaybackStateCompat.ACTION_SKIP_TO_NEXT);
        playbackStateActions.put("seekto", PlaybackStateCompat.ACTION_SEEK_TO);
        playbackStateActions.put("stop", PlaybackStateCompat.ACTION_STOP);

        // arrancar con TODO marcado → el primer update() arma la real
        possibleActionsUpdate = true;
        playbackStateUpdate = true;
        mediaMetadataUpdate = true;
        notificationUpdate = true;
        update();
    }

    public void destroy() {
        try {
            if (mediaSession != null) {
                mediaSession.setActive(false);
                mediaSession.release();
            }
        } catch (Exception e) {
            Log.w(TAG, "release mediaSession: " + e);
        }
        mediaSession = null;
        // 🫧 r19: jamás dejar la burbujita huérfana por ahí
        ocultarBurbuja();
        stopForeground(true);
        stopSelf();
    }

    // ═════════════════════════════════════════════════════════
    // 🫧 r19 + 🎛️ r20 — BURBUJA FLOTANTE SOBRE OTRAS APPS (port
    // del mecanismo de PowerTrack v1.0.8): bolita verde Winamp
    // con TYPE_APPLICATION_OVERLAY que se arrastra con el dedo.
    // r20: mientras suena muestra BARRAS DE EQ animadas (en pausa
    // una ♪ quieta); tap corto despliega el PANEL del mini
    // reproductor (◀◀ ▶/❚❚ ▶▶ + título); sostener abre WinTrack.
    // Solo con el permiso «Mostrar sobre otras apps» concedido;
    // sin él, todo sigue funcionando igual (solo no hay bolita).
    // ═════════════════════════════════════════════════════════

    /** ¿Tiene el permiso «Mostrar sobre otras apps»? */
    public boolean permisoEncima() {
        if (Build.VERSION.SDK_INT < 23) return true;
        try {
            return Settings.canDrawOverlays(this);
        } catch (Throwable t) {
            return false;
        }
    }

    /** Muestra la burbujita (si el permiso está concedido). */
    private void mostrarBurbuja() {
        if (burbuja != null) return;
        if (Build.VERSION.SDK_INT < 26) return;
        if (!permisoEncima()) return;
        try {
            final WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
            if (wm == null) return;
            final android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
            final float dens = dm.density;
            final int lado = Math.round(46f * dens);
            final VistaBurbuja vb = new VistaBurbuja(this);
            final WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                lado, lado,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT);
            lp.gravity = Gravity.TOP | Gravity.START;
            if (burbujaX < 0 || burbujaY < 0) {
                burbujaX = Math.max(0, dm.widthPixels - lado - Math.round(16f * dens));
                burbujaY = Math.round(90f * dens);
            }
            lp.x = burbujaX;
            lp.y = burbujaY;
            vb.setOnTouchListener(new View.OnTouchListener() {
                private float x0 = 0f, y0 = 0f;
                private int px0 = 0, py0 = 0;
                private boolean movido = false;
                @Override
                public boolean onTouch(View v, MotionEvent ev) {
                    switch (ev.getActionMasked()) {
                        case MotionEvent.ACTION_DOWN:
                            x0 = ev.getRawX();
                            y0 = ev.getRawY();
                            px0 = lp.x;
                            py0 = lp.y;
                            movido = false;
                            return true;
                        case MotionEvent.ACTION_MOVE:
                            float dx = ev.getRawX() - x0;
                            float dy = ev.getRawY() - y0;
                            if (Math.abs(dx) > 8f || Math.abs(dy) > 8f) movido = true;
                            lp.x = px0 + (int) dx;
                            lp.y = py0 + (int) dy;
                            try { wm.updateViewLayout(vb, lp); } catch (Throwable ignored) { }
                            if (panel != null) seguirPanel();
                            return true;
                        case MotionEvent.ACTION_UP:
                            burbujaX = lp.x;
                            burbujaY = lp.y;
                            // 🎛️ r21: tap corto → SOLO panel; arrastrar → mover.
                            // La burbujita NUNCA abre la app (si querés la app,
                            // la abrís vos del launcher — cero sorpresas).
                            if (!movido) alternarPanel();
                            return true;
                        case MotionEvent.ACTION_CANCEL:
                            return true;
                        default:
                            return false;
                    }
                }
            });
            wm.addView(vb, lp);
            burbuja = vb;
        } catch (Throwable t) {
            // sin permiso o WindowManager caprichoso: la música
            // suena igual, solo no hay burbujita — nunca tumbar la app
            burbuja = null;
            Log.w(TAG, "mostrarBurbuja (ignorada): " + t);
        }
    }

    /** Esconde la burbujita. */
    private void ocultarBurbuja() {
        if (burbuja == null) return;
        ocultarPanel();
        try {
            WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
            if (wm != null) wm.removeView(burbuja);
        } catch (Throwable ignored) { }
        burbuja = null;
    }

    // ═══════════════════════════ r20: PANEL DEL MINI REPRODUCTOR ═══
    // Pastilla desplegable al tocar la burbujita: título/artista con
    // marquesina, botones ◀◀ ▶/❚❚ ▶▶ y ✕. Los botones llaman a los
    // MISMOS handlers JS de la notificación (plugin.actionCallback),
    // así que play/pausa/siguiente/anterior funcionan igual de bien.
    // ═══════════════════════════════════════════════════════════

    /** Tap en la burbujita: muestra u oculta el panel. */
    private void alternarPanel() {
        if (tapCerroPanel) { tapCerroPanel = false; return; }
        if (panel != null) ocultarPanel();
        else mostrarPanel();
    }

    /** Refresca icono del botón central según estado (▶/❚❚). */
    private void refrescarBotonPlay() {
        if (panelBotonPlay == null) return;
        final boolean suena = playbackState == PlaybackStateCompat.STATE_PLAYING;
        panelBotonPlay.setText(suena ? "❚❚" : "▶");
        panelBotonPlay.setContentDescription(suena ? "Pausar" : "Reproducir");
    }

    /** 🎛️ r21: repinta 🔀/🔁/VOL del panel según los modos actuales. */
    private void refrescarModosPanel() {
        if (panelBotonAleatorio != null) {
            panelBotonAleatorio.setTextColor(modoAleatorio ? 0xFF06120A : 0xFF9EF01A);
            panelBotonAleatorio.setBackgroundColor(modoAleatorio ? 0xFF9EF01A : 0x00000000);
            panelBotonAleatorio.setContentDescription(modoAleatorio ? "Aleatorio activado" : "Aleatorio desactivado");
        }
        if (panelBotonRepetir != null) {
            panelBotonRepetir.setText("uno".equals(modoRepetir) ? "🔂" : "🔁");
            final boolean repite = !"off".equals(modoRepetir);
            panelBotonRepetir.setTextColor(repite ? 0xFF06120A : 0xFF9EF01A);
            panelBotonRepetir.setBackgroundColor(repite ? 0xFF9EF01A : 0x00000000);
            panelBotonRepetir.setContentDescription("off".equals(modoRepetir) ? "Repetir desactivado" : ("uno".equals(modoRepetir) ? "Repetir esta canción" : "Repetir toda la lista"));
        }
        if (panelTextoVolumen != null) {
            panelTextoVolumen.setText(volumenActual >= 0 ? "VOL " + volumenActual + "%" : "VOL");
        }
        if (panelTextoEq != null) {
            panelTextoEq.setText(presetEq.isEmpty() ? "EQ Personalizado" : "EQ " + presetEq);
        }
    }

    /** 🎲 r22: lista de presets de EQ que el JS puede empujar. */
    public void fijarPresetsEq(java.util.List<String> nombres) {
        // ojo: el campo es final (ArrayList) → se MUTA, no se reasigna
        if (nombres == null || nombres.isEmpty()) return;
        presetsEq.clear();
        presetsEq.addAll(nombres);
    }

    /** 🎛️ r21+r22: el JS empuja 🔀/🔁/volumen/preset-EQ para repintar. */
    public void setModos(boolean aleatorio, String repetir, int volumen, String presetEq) {
        this.modoAleatorio = aleatorio;
        this.modoRepetir = repetir == null ? "off" : repetir;
        this.volumenActual = Math.max(0, Math.min(100, volumen));
        this.presetEq = presetEq == null ? "" : presetEq;
        enHiloPrincipal(new Runnable() {
            @Override public void run() { refrescarModosPanel(); }
        });
    }

    /** Despliega el panel anclado a la bolita. */
    private void mostrarPanel() {
        if (burbuja == null || panel != null) return;
        if (Build.VERSION.SDK_INT < 26) return;
        if (!permisoEncima()) return;
        try {
            final WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
            if (wm == null) return;
            final android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
            final float dens = dm.density;

            // — fila 1: título/artista + ✕ —
            panelTitulo = new TextView(this);
            panelTitulo.setText(title.isEmpty() ? "WinTrack" : title);
            panelTitulo.setTextColor(0xFF9EF01A);
            panelTitulo.setTypeface(Typeface.DEFAULT_BOLD);
            panelTitulo.setTextSize(13);
            panelTitulo.setSingleLine(true);
            panelTitulo.setMarqueeRepeatLimit(-1);
            panelTitulo.setEllipsize(android.text.TextUtils.TruncateAt.MARQUEE);
            panelTitulo.setSelected(true); // arranca la marquesina
            panelArtista = new TextView(this);
            panelArtista.setText(artist.isEmpty() ? "mini reproductor" : artist);
            panelArtista.setTextColor(0xCC9EF01A);
            panelArtista.setTextSize(11);
            panelArtista.setSingleLine(true);

            LinearLayout filaTexto = new LinearLayout(this);
            filaTexto.setOrientation(LinearLayout.VERTICAL);
            filaTexto.addView(panelTitulo, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
            filaTexto.addView(panelArtista, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

            // ✕ para cerrar el panel sin tocar afuera
            TextView bCerrar = new TextView(this);
            bCerrar.setText("✕");
            bCerrar.setTextColor(0x999EF01A);
            bCerrar.setTextSize(14);
            bCerrar.setGravity(Gravity.CENTER);
            bCerrar.setContentDescription("Cerrar");
            bCerrar.setOnTouchListener(new View.OnTouchListener() {
                @Override
                public boolean onTouch(View v, MotionEvent ev) {
                    if (ev.getActionMasked() == MotionEvent.ACTION_UP) {
                        v.performClick();
                        ocultarPanel();
                    }
                    return true; // ídem botones: consumir el DOWN
                }
            });

            LinearLayout fila1 = new LinearLayout(this);
            fila1.setOrientation(LinearLayout.HORIZONTAL);
            fila1.setGravity(Gravity.CENTER_VERTICAL);
            LinearLayout.LayoutParams lpTexto = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
            lpTexto.setMarginStart(Math.round(4f * dens));
            fila1.addView(filaTexto, lpTexto);
            fila1.addView(bCerrar);

            // — fila 2: 🔀 ◀◀ ▶/❚❚ ▶▶ 🔁 —
            LinearLayout filaBotones = new LinearLayout(this);
            filaBotones.setOrientation(LinearLayout.HORIZONTAL);
            filaBotones.setGravity(Gravity.CENTER);

            panelBotonAleatorio = botonPanel("🔀", "Aleatorio", new Runnable() { @Override public void run() { accionBurbuja("shuffle"); } });
            panelBotonAleatorio.setTextSize(15);
            TextView bPrev = botonPanel("◀◀", "Anterior", new Runnable() { @Override public void run() { accionBurbuja("previoustrack"); } });
            panelBotonPlay = botonPanel("▶", "Reproducir", new Runnable() { @Override public void run() { accionBurbuja(playbackState == PlaybackStateCompat.STATE_PLAYING ? "pause" : "play"); } });
            TextView bNext = botonPanel("▶▶", "Siguiente", new Runnable() { @Override public void run() { accionBurbuja("nexttrack"); } });
            panelBotonRepetir = botonPanel("🔁", "Repetir", new Runnable() { @Override public void run() { accionBurbuja("repeat"); } });
            panelBotonRepetir.setTextSize(15);
            refrescarBotonPlay();
            refrescarModosPanel();

            filaBotones.addView(panelBotonAleatorio);
            filaBotones.addView(bPrev);
            filaBotones.addView(panelBotonPlay);
            filaBotones.addView(bNext);
            filaBotones.addView(panelBotonRepetir);

            // — fila 4: EQ ◄ preset ► —
            LinearLayout filaEq = new LinearLayout(this);
            filaEq.setOrientation(LinearLayout.HORIZONTAL);
            filaEq.setGravity(Gravity.CENTER);
            TextView bEqAnt = botonPanel("◄", "Preset anterior", new Runnable() { @Override public void run() { accionBurbuja("eqanterior"); } });
            bEqAnt.setTextSize(11);
            panelTextoEq = new TextView(this);
            panelTextoEq.setTextColor(0xCC9EF01A);
            panelTextoEq.setTextSize(11);
            panelTextoEq.setTypeface(Typeface.DEFAULT_BOLD);
            panelTextoEq.setGravity(Gravity.CENTER);
            panelTextoEq.setSingleLine(true);
            panelTextoEq.setText(presetEq.isEmpty() ? "EQ Personalizado" : "EQ " + presetEq);
            LinearLayout.LayoutParams lpEq = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
            lpEq.setMarginStart(Math.round(10f * dens));
            lpEq.setMarginEnd(Math.round(10f * dens));
            filaEq.addView(bEqAnt);
            filaEq.addView(panelTextoEq, lpEq);
            TextView bEqSig = botonPanel("►", "Preset siguiente", new Runnable() { @Override public void run() { accionBurbuja("eqsiguiente"); } });
            bEqSig.setTextSize(11);
            filaEq.addView(bEqSig);

            // — fila 3: volumen − VOL% + —
            LinearLayout filaVolumen = new LinearLayout(this);
            filaVolumen.setOrientation(LinearLayout.HORIZONTAL);
            filaVolumen.setGravity(Gravity.CENTER);
            TextView bVolMenos = botonPanel("−", "Bajar volumen", new Runnable() { @Override public void run() { accionBurbuja("volumenmenos"); } });
            bVolMenos.setTextSize(13);
            panelTextoVolumen = new TextView(this);
            panelTextoVolumen.setTextColor(0xCC9EF01A);
            panelTextoVolumen.setTextSize(12);
            panelTextoVolumen.setTypeface(Typeface.DEFAULT_BOLD);
            panelTextoVolumen.setGravity(Gravity.CENTER);
            panelTextoVolumen.setText(volumenActual >= 0 ? "VOL " + volumenActual + "%" : "VOL");
            LinearLayout.LayoutParams lpVol = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
            lpVol.setMarginStart(Math.round(10f * dens));
            lpVol.setMarginEnd(Math.round(10f * dens));
            filaVolumen.addView(bVolMenos);
            filaVolumen.addView(panelTextoVolumen, lpVol);
            TextView bVolMas = botonPanel("+", "Subir volumen", new Runnable() { @Override public void run() { accionBurbuja("volumenmas"); } });
            bVolMas.setTextSize(13);
            filaVolumen.addView(bVolMas);

            // — raíz vertical de 3 filas —
            LinearLayout raiz = new LinearLayout(this);
            raiz.setOrientation(LinearLayout.VERTICAL);
            GradientDrawable fondoPanel = new GradientDrawable();
            fondoPanel.setCornerRadius(Math.round(18f * dens));
            fondoPanel.setColor(0xF20A0F08);
            fondoPanel.setStroke(Math.round(1.5f * dens), 0x669EF01A);
            raiz.setBackground(fondoPanel);
            int pad = Math.round(12f * dens);
            raiz.setPadding(pad, pad, pad, pad);
            LinearLayout.LayoutParams margen2 = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            margen2.topMargin = Math.round(8f * dens);
            LinearLayout.LayoutParams margen3 = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            margen3.topMargin = Math.round(8f * dens);
            raiz.addView(fila1);
            raiz.addView(filaBotones, margen2);
            raiz.addView(filaEq, margen3);
            LinearLayout.LayoutParams margen4 = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            margen4.topMargin = Math.round(8f * dens);
            raiz.addView(filaVolumen, margen4);

            WindowManager.LayoutParams lpPanel = new WindowManager.LayoutParams(
                Math.round(264f * dens), WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                    | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH,
                PixelFormat.TRANSLUCENT);
            lpPanel.gravity = Gravity.TOP | Gravity.START;
            lpPanel.x = burbujaX + Math.round(50f * dens);
            lpPanel.y = burbujaY + Math.round(4f * dens);
            // clamp horizontal: que el panel nunca se salga de la pantalla
            try {
                int anchoEst = Math.round(264f * dens);
                if (lpPanel.x + anchoEst > dm.widthPixels) {
                    lpPanel.x = Math.max(0, burbujaX - anchoEst - Math.round(50f * dens));
                }
                if (lpPanel.y + Math.round(230f * dens) > dm.heightPixels) {
                    lpPanel.y = Math.max(0, dm.heightPixels - Math.round(240f * dens));
                }
            } catch (Throwable ignored) { }
            raiz.setOnTouchListener(new View.OnTouchListener() {
                @Override
                public boolean onTouch(View v, MotionEvent ev) {
                    if (ev.getActionMasked() == MotionEvent.ACTION_OUTSIDE) {
                        // r21 guerra de toggles: si este toque afuera es
                        // un tap en la burbujita, su UP llegaría después
                        // y reabriría el panel → marcamos para que
                        // alternarPanel lo consuma. Los toques en OTRAS
                        // apps no tienen UP en la burbuja: el flag se
                        // limpia solo a los 350ms y no molesta.
                        tapCerroPanel = true;
                        ocultarPanel();
                        hiloPrincipal.postDelayed(limpiarTapCerro, 350L);
                    }
                    return false; // deja pasar los taps a los botones
                }
            });

            wm.addView(raiz, lpPanel);
            panel = raiz;
            // auto-cierre a los 8s sin interacción (no molesta)
            hiloPrincipal.postDelayed(cerrarPanelAuto, 8000L);
        } catch (Throwable t) {
            panel = null;
            Log.w(TAG, "mostrarPanel (ignorado): " + t);
        }
    }

    /** Cierra el panel y limpia. */
    private void ocultarPanel() {
        if (panel == null) return;
        hiloPrincipal.removeCallbacks(cerrarPanelAuto);
        try {
            WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
            if (wm != null) wm.removeView(panel);
        } catch (Throwable ignored) { }
        panel = null;
        panelTitulo = null;
        panelArtista = null;
        panelBotonPlay = null;
        panelBotonAleatorio = null;
        panelBotonRepetir = null;
        panelTextoVolumen = null;
        panelTextoEq = null;
    }

    /** Al arrastrar la bolita: el panel la sigue. */
    private void seguirPanel() {
        if (panel == null) return;
        try {
            WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
            if (wm == null) return;
            WindowManager.LayoutParams lpP = (WindowManager.LayoutParams) panel.getLayoutParams();
            final android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
            final float dens = dm.density;
            lpP.x = burbujaX + Math.round(50f * dens);
            lpP.y = burbujaY + Math.round(4f * dens);
            int anchoEst = Math.round(264f * dens);
            if (lpP.x + anchoEst > dm.widthPixels) {
                lpP.x = Math.max(0, burbujaX - anchoEst - Math.round(50f * dens));
            }
            if (lpP.y + Math.round(230f * dens) > dm.heightPixels) {
                lpP.y = Math.max(0, dm.heightPixels - Math.round(240f * dens));
            }
            wm.updateViewLayout(panel, lpP);
        } catch (Throwable ignored) { }
    }

    /**
     * Botón del panel → mismo camino que la notificación: resuelve el
     * handler JS con plugin.actionCallback. Si no hay handler (p.ej.
     * WebView muerta), cae al MediaSession directo como plan B.
     */
    private void accionBurbuja(final String accion) {
        final MediaSessionPlugin p = plugin;
        // 🛠️ r22: blindaje total — NINGÚN botón puede tumbar la
        // app; cada camino abajo ya tiene su propio try/catch
        // (el Runnable y el plan B sin plugin).
        if (p != null) {
                hiloPrincipal.post(new Runnable() {
                @Override public void run() {
                    try {
                        if (p.hasActionHandler(accion)) p.actionCallback(accion);
                        else if (mediaSession != null && mediaSession.getController() != null) {
                            // plan B: MediaSession directo
                            if ("play".equals(accion)) mediaSession.getController().getTransportControls().play();
                            else if ("pause".equals(accion)) mediaSession.getController().getTransportControls().pause();
                            else if ("nexttrack".equals(accion)) mediaSession.getController().getTransportControls().skipToNext();
                            else if ("previoustrack".equals(accion)) mediaSession.getController().getTransportControls().skipToPrevious();
                        }
                    } catch (Throwable ignored) { }
                }
            });
            return;
        }
        // sin plugin (servicio suelto): MediaSession directo
        try {
            if (mediaSession != null && mediaSession.getController() != null) {
                if ("play".equals(accion)) mediaSession.getController().getTransportControls().play();
                else if ("pause".equals(accion)) mediaSession.getController().getTransportControls().pause();
                else if ("nexttrack".equals(accion)) mediaSession.getController().getTransportControls().skipToNext();
                else if ("previoustrack".equals(accion)) mediaSession.getController().getTransportControls().skipToPrevious();
            }
        } catch (Throwable ignored) { }
    }

    /** Arma un botón del panel con estilo Winamp. */
    private TextView botonPanel(String simbolo, String desc, final Runnable alTocar) {
        final TextView b = new TextView(this);
        b.setText(simbolo);
        b.setTextColor(0xFF9EF01A);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextSize(15);
        b.setGravity(Gravity.CENTER);
        b.setContentDescription(desc);
        GradientDrawable fondoB = new GradientDrawable();
        fondoB.setShape(GradientDrawable.OVAL);
        fondoB.setColor(0x339EF01A);
        fondoB.setStroke(Math.round(1f * dens()), 0x809EF01A);
        b.setBackground(fondoB);
        // 🎲 r22: más chiquitos y elegantes — círculo fino
        b.setPadding(Math.round(7f * dens()), Math.round(4f * dens()), Math.round(7f * dens()), Math.round(4f * dens()));
        b.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent ev) {
                // consumir TODO: sin consumir el DOWN, este botón
                // jamás recibiría el UP (se lo queda el panel)
                if (ev.getActionMasked() == MotionEvent.ACTION_UP) {
                    v.performClick();
                    try { alTocar.run(); } catch (Throwable t) { Log.w(TAG, "botón panel: " + t); }
                    // mantener el panel vivo 6s más tras cada uso
                    hiloPrincipal.removeCallbacks(cerrarPanelAuto);
                    hiloPrincipal.postDelayed(cerrarPanelAuto, 6000L);
                }
                return true;
            }
        });
        return b;
    }

    private float dens() {
        try { return getResources().getDisplayMetrics().density; }
        catch (Throwable t) { return 2.5f; }
    }

    /**
     * 🛠️ r22 — FIX CRASH: los @PluginMethod del bridge llegan por
     * el HandlerThread «CapacitorPlugins» de Capacitor, NO por el
     * hilo principal. En r21 setPlaybackState/setModos/setTitle
     * tocaban vistas desde ese hilo → CalledFromWrongThreadException
     * → moría el PROCESO (la app entera) al apretar cualquier
     * botón del panel. Regla: toda operación de vistas pasa por
     * acá; si ya estamos en el principal, directo.
     */
    private void enHiloPrincipal(Runnable r) {
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
            try { r.run(); } catch (Throwable t) { Log.w(TAG, "op vista (main): " + t); }
        } else {
            hiloPrincipal.post(new Runnable() {
                @Override public void run() {
                    try { r.run(); } catch (Throwable t) { Log.w(TAG, "op vista: " + t); }
                }
            });
        }
    }

    // ═════════════════════════════════════════════════════════
    // 🎛️ r20 — VISTA DE LA BURBUJITA: círculo verde Winamp con
    // ♪ quieta en pausa y 4 barras de ecualizador REBOTANDO al
    // ritmo mientras suena (animación dibujada a mano, igual de
    // liviana que la marquesina del panel).
    // ═════════════════════════════════════════════════════════
    private final class VistaBurbuja extends View {
        private final android.graphics.Paint pBorde = new android.graphics.Paint(Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint pBarras = new android.graphics.Paint(Paint.ANTI_ALIAS_FLAG);
        private final int[] fases = {0, 3, 1, 4};

        VistaBurbuja(Context c) { super(c); }

        @Override
        protected void onDraw(android.graphics.Canvas lienzo) {
            final int w = getWidth(), h = getHeight();
            if (w <= 0 || h <= 0) return;
            final float r = Math.min(w, h) / 2f;
            pBorde.setStyle(Paint.Style.FILL);
            pBorde.setColor(0xFF9EF01A);
            lienzo.drawCircle(w / 2f, h / 2f, r - Math.max(2f, r * 0.06f), pBorde);
            pBorde.setStyle(Paint.Style.STROKE);
            pBorde.setStrokeWidth(Math.max(2f, r * 0.07f));
            pBorde.setColor(0x9906120A);
            lienzo.drawCircle(w / 2f, h / 2f, r - Math.max(2f, r * 0.06f), pBorde);
            pBarras.setColor(0xFF06120A);
            final boolean suena = playbackState == PlaybackStateCompat.STATE_PLAYING;
            if (!suena) {
                // pausa: ♪ quieta centrada
                pBarras.setStyle(Paint.Style.FILL);
                pBarras.setTextSize(w * 0.42f);
                pBarras.setTypeface(Typeface.DEFAULT_BOLD);
                pBarras.setTextAlign(android.graphics.Paint.Align.CENTER);
                lienzo.drawText("♪", w / 2f, h / 2f + w * 0.16f, pBarras);
                return;
            }
            // suena: 4 barras rebotando (onda seno por fase) — la
            // altura de cada barra se calcula inline al dibujarla
            final float momento = (getDrawingTime() % 1000L) / 1000f;
            pBarras.setStyle(Paint.Style.FILL);
            final float sep = w * 0.055f;
            final float anchoB = (w * 0.62f - sep * 3f) / 4f;
            final float yCentro = h / 2f;
            for (int i = 0; i < 4; i++) {
                final float x0b = (float) (w * 0.19 + i * (anchoB + sep));
                final float alto = Math.max(anchoB * 0.6f, w * 0.62f * (0.30f + 0.28f * (0.5f + 0.5f * (float) Math.sin((momento + fases[i] / 5f) * 2f * (float) Math.PI))));
                lienzo.drawRect(x0b, yCentro - alto / 2f, x0b + anchoB, yCentro + alto / 2f, pBarras);
            }
        }

        @Override
        protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            removeCallbacks(animar);
            postOnAnimation(animar);
        }

        @Override
        protected void onDetachedFromWindow() {
            super.onDetachedFromWindow();
            removeCallbacks(animar);
        }

        private final Runnable animar = new Runnable() {
            @Override public void run() {
                // solo gira mientras SUENA — en pausa el onDraw sale
                // temprano con la ♪ quieta y no gasta batería
                if (playbackState == PlaybackStateCompat.STATE_PLAYING) {
                    postOnAnimation(this);
                    invalidate();
                } else {
                    invalidate(); // un último repaso por si recién pausó
                }
            }
        };

        /** Despierta la animación (p.ej. tras pausar y volver a dar play). */
        void reanudar() {
            removeCallbacks(animar);
            postOnAnimation(animar);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // 🔧 guard: el original pasaba mediaSession null al MediaButtonReceiver
        if (mediaSession != null && intent != null) {
            try {
                MediaButtonReceiver.handleIntent(mediaSession, intent);
            } catch (Exception e) {
                Log.w(TAG, "onStartCommand: " + e);
            }
        }
        return START_STICKY;
    }

    public void setPlaybackState(int playbackState) {
        if (this.playbackState == playbackState) return;
        this.playbackState = playbackState;
        playbackStateUpdate = true;
        possibleActionsUpdate = true;
        // 🎛️ r21: la burbujita vive mientras haya una sesión de
        // música (playing O paused) — al pausar SE QUEDA (con la
        // ♪ quieta) para poder reanudar desde el panel; solo se
        // esconde al detener (none/stop) o cerrar la notificación.
        final boolean conSesion = playbackState == PlaybackStateCompat.STATE_PLAYING
            || playbackState == PlaybackStateCompat.STATE_PAUSED;
        this.burbujaDeseada = conSesion;
        // 🛠️ r22: esto puede llegar por el HandlerThread del
        // bridge → las vistas SOLO desde el hilo principal.
        enHiloPrincipal(new Runnable() {
            @Override public void run() {
                if (conSesion) {
                    mostrarBurbuja();
                    // despertar las barras si venían de pausa
                    if (burbuja instanceof VistaBurbuja) ((VistaBurbuja) burbuja).reanudar();
                } else {
                    ocultarBurbuja();
                }
                refrescarBotonPlay();
            }
        });
    }

    public void setTitle(String title)  {
        if (!this.title.equals(title)) {
            this.title = title;
            mediaMetadataUpdate = true;
            notificationUpdate = true;
            final String t = title.isEmpty() ? "WinTrack" : title;
            enHiloPrincipal(new Runnable() {
                @Override public void run() { if (panelTitulo != null) panelTitulo.setText(t); }
            });
        }
    }

    public void setArtist(String artist) {
        if (!this.artist.equals(artist)) {
            this.artist = artist;
            mediaMetadataUpdate = true;
            notificationUpdate = true;
            final String a = artist.isEmpty() ? "mini reproductor" : artist;
            enHiloPrincipal(new Runnable() {
                @Override public void run() { if (panelArtista != null) panelArtista.setText(a); }
            });
        }
    }

    public void setAlbum(String album) {
        if (!this.album.equals(album)) {
            this.album = album;
            mediaMetadataUpdate = true;
            notificationUpdate = true;
        }
    }

    public void setArtwork(Bitmap artwork) {
        this.artwork = artwork;
        mediaMetadataUpdate = true;
        notificationUpdate = true;
    }

    public void setDuration(long duration) {
        if (this.duration != duration) {
            this.duration = duration;
            mediaMetadataUpdate = true;
            notificationUpdate = true;
        }
    }

    public void setPosition(long position) {
        if (this.position != position) {
            this.position = position;
            playbackStateUpdate = true;
        }
    }

    public void setPlaybackSpeed(float playbackSpeed) {
        if (this.playbackSpeed != playbackSpeed) {
            this.playbackSpeed = playbackSpeed;
            playbackStateUpdate = true;
        }
    }

    @SuppressLint("RestrictedApi")
    public void update() {
        if (possibleActionsUpdate) {
            if (notificationBuilder != null) {
                notificationBuilder.mActions.clear();
            }

            long activePlaybackStateActions = 0;
            int[] activeCompactViewActionIndices = new int[3];

            int notificationActionIndex = 0;
            int compactNotificationActionIndicesIndex = 0;
            for (String actionName : possibleActions) {
                if (plugin != null && plugin.hasActionHandler(actionName)) {
                    if (actionName.equals("play") && playbackState != PlaybackStateCompat.STATE_PAUSED) {
                        continue;
                    }
                    if (actionName.equals("pause") && playbackState != PlaybackStateCompat.STATE_PLAYING) {
                        continue;
                    }

                    if (playbackStateActions.containsKey(actionName)) {
                        activePlaybackStateActions = activePlaybackStateActions | playbackStateActions.get(actionName);
                    }

                    if (notificationActions.containsKey(actionName) && notificationBuilder != null) {
                        notificationBuilder.addAction(notificationActions.get(actionName));
                        if (possibleCompactViewActions.contains(actionName) && compactNotificationActionIndicesIndex < 3) {
                            activeCompactViewActionIndices[compactNotificationActionIndicesIndex] = notificationActionIndex;
                            compactNotificationActionIndicesIndex++;
                        }
                        notificationActionIndex++;
                    }
                }
            }

            if (playbackStateBuilder != null) {
                playbackStateBuilder.setActions(activePlaybackStateActions);
            }
            if (notificationStyle != null) {
                if (compactNotificationActionIndicesIndex > 0) {
                    notificationStyle.setShowActionsInCompactView(Arrays.copyOfRange(activeCompactViewActionIndices, 0, compactNotificationActionIndicesIndex));
                } else {
                    notificationStyle.setShowActionsInCompactView();
                }
            }

            possibleActionsUpdate = false;
            playbackStateUpdate = true;
            notificationUpdate = true;
        }

        if (playbackStateUpdate && playbackStateBuilder != null && mediaSession != null) {
            playbackStateBuilder.setState(this.playbackState, this.position, this.playbackSpeed);
            mediaSession.setPlaybackState(playbackStateBuilder.build());
            playbackStateUpdate = false;
        }

        if (mediaMetadataUpdate && mediaMetadataBuilder != null && mediaSession != null) {
            mediaMetadataBuilder
                    .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
                    .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist)
                    .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, album)
                    .putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, artwork)
                    .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, duration);
            mediaSession.setMetadata(mediaMetadataBuilder.build());
            mediaMetadataUpdate = false;
        }

        if (notificationUpdate && notificationBuilder != null && notificationManager != null) {
            notificationBuilder
                    .setContentTitle(title)
                    .setContentText(artist + " - " + album)
                    .setLargeIcon(artwork)
                    .setOngoing(playbackState == PlaybackStateCompat.STATE_PLAYING);
            try {
                // 🔧 r18: publicar como FOREGROUND (no notify) — las
                // notificaciones del servicio en primer plano de tipo
                // mediaPlayback están EXENTAS del permiso de Android 13+
                // y nunca quedan tapadas; además así el sistema siempre
                // muestra los controles de medios del MediaStyle.
                if (Build.VERSION.SDK_INT >= 29) {
                    startForeground(NOTIFICATION_ID, notificationBuilder.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIFICATION_ID, notificationBuilder.build());
                }
            } catch (Exception e) {
                // si ya no estamos en foreground (usuario pausó y el
                // sistema nos bajó), publicar normal como respaldo
                try {
                    notificationManager.notify(NOTIFICATION_ID, notificationBuilder.build());
                } catch (Exception e2) {
                    Log.w(TAG, "notify respaldo: " + e2);
                }
            }
            notificationUpdate = false;
        }
    }

    public void updatePossibleActions() {
        this.possibleActionsUpdate = true;
        this.update();
    }
}
