package io.github.jofr.capacitor.mediasessionplugin;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.IBinder;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.Base64;
import android.util.Log;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

// ═══════════════════════════════════════════════════════════
// 🔧 VERSIÓN PARCHETEADA (WinTrack r16) — bugs upstream:
//
// 1) setMetadata NPE (issues #14/#19): call.getArray("artwork")
//    devuelve null cuando el JS no manda artwork (nuestro caso) —
//    el original hacía artworkArray.toList() igual → NPE. FIX:
//    null-check antes de tocar la lista.
//
// 2) unbindService doble / lifecycle (issue #24): el original
//    desbindea al pausar y re-bindea al dar play; si la app se
//    pausa/resume rápido, unbind doble = IllegalArgumentException
//    → crash. FIX: estado bindeado con try/catch y nunca crashear
//    el hilo del plugin por el servicio.
// ═══════════════════════════════════════════════════════════

@CapacitorPlugin(name = "MediaSession")
public class MediaSessionPlugin extends Plugin {
    private static final String TAG = "MediaSessionPlugin";

    private boolean startServiceOnlyDuringPlayback = true;

    private String title = "";
    private String artist = "";
    private String album = "";
    private Bitmap artwork = null;
    private String playbackState = "none";
    private double duration = 0.0;
    private double position = 0.0;
    private double playbackRate = 1.0;
    private final Map<String, PluginCall> actionHandlers = new HashMap<>();

    private MediaSessionService service = null;
    private boolean conectando = false;

    private final ServiceConnection serviceConnection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName componentName, IBinder iBinder) {
            MediaSessionService.LocalBinder binder = (MediaSessionService.LocalBinder) iBinder;
            service = binder.getService();
            conectando = false;
            Intent intent = new Intent(getActivity(), getActivity().getClass());
            service.connectAndInitialize(MediaSessionPlugin.this, intent);
            updateServiceMetadata();
            updateServicePlaybackState();
            updateServicePositionState();
            reenviarModos(); // 🛠️ r22: service nuevo → modos del panel
        }

        @Override
        public void onServiceDisconnected(ComponentName componentName) {
            Log.d(TAG, "Disconnected from MediaSessionService");
        }
    };

    @Override
    public void load() {
        super.load();

        final String foregroundServiceConfig = getConfig().getString("foregroundService", "");
        if (foregroundServiceConfig.equals("always")) {
            startServiceOnlyDuringPlayback = false;
        }

        if (!startServiceOnlyDuringPlayback) {
            startMediaService();
        }
    }

    public void startMediaService() {
        if (conectando) return;
        conectando = true;
        try {
            Intent intent = new Intent(getActivity(), MediaSessionService.class);
            ContextCompat.startForegroundService(getContext(), intent);
            getContext().bindService(intent, serviceConnection, Context.BIND_AUTO_CREATE);
        } catch (Exception e) {
            // 🔧 nunca crashear por el servicio: la música suena igual,
            // solo se pierde la notificación hasta el próximo intento.
            conectando = false;
            Log.w(TAG, "startMediaService falló (se reintenta al próximo play): " + e);
        }
    }

    private void stopMediaService() {
        if (service == null && !conectando) return;
        try {
            getContext().unbindService(serviceConnection);
        } catch (IllegalArgumentException e) {
            // ya desbindeado — estado limpio
        } catch (Exception e) {
            Log.w(TAG, "unbindService: " + e);
        }
        service = null;
        conectando = false;
    }

    private void updateServiceMetadata() {
        if (service == null) return;
        service.setTitle(title);
        service.setArtist(artist);
        service.setAlbum(album);
        service.setArtwork(artwork);
        service.update();
    }


    private Bitmap urlToBitmap(String url) {
        try {
            final boolean blobUrl = url.startsWith("blob:");
            if (blobUrl) {
                Log.i(TAG, "Converting Blob URLs to Bitmap for media artwork is not yet supported");
            }

            final boolean httpUrl = url.startsWith("http");
            if (httpUrl) {
                HttpURLConnection connection = (HttpURLConnection) (new URL(url)).openConnection();
                connection.setDoInput(true);
                connection.connect();
                InputStream inputStream = connection.getInputStream();
                return BitmapFactory.decodeStream(inputStream);
            }

            int base64Index = url.indexOf(";base64,");
            if (base64Index != -1) {
                String base64Data = url.substring(base64Index + 8);
                byte[] decoded = Base64.decode(base64Data, Base64.DEFAULT);
                return BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
            }
            return null;
        } catch (Exception e) {
            // 🔧 artwork es decorativo: un URL roto NO puede tumbar la app
            Log.w(TAG, "urlToBitmap falló (artwork ignorado): " + e);
            return null;
        }
    }

    @PluginMethod
    public void setMetadata(PluginCall call) {
        title = call.getString("title", title);
        artist = call.getString("artist", artist);
        album = call.getString("album", album);

        // 🔧 FIX NPE: artwork es OPCIONAL — getArray devuelve null si no vino
        JSArray artworkArray = call.getArray("artwork");
        if (artworkArray != null) {
            try {
                final List<JSONObject> artworkList = artworkArray.toList();
                for (JSONObject artwork : artworkList) {
                    String src = artwork.getString("src");
                    if (src != null) {
                        Bitmap b = urlToBitmap(src);
                        if (b != null) this.artwork = b;
                    }
                }
            } catch (JSONException e) {
                Log.w(TAG, "artwork inválido (ignorado): " + e);
            }
        }

        if (service != null) updateServiceMetadata();
        call.resolve();
    }

    private void updateServicePlaybackState() {
        if (service == null) return;
        if (playbackState.equals("playing")) {
            service.setPlaybackState(PlaybackStateCompat.STATE_PLAYING);
            service.update();
        } else if (playbackState.equals("paused")) {
            service.setPlaybackState(PlaybackStateCompat.STATE_PAUSED);
            service.update();
        } else {
            service.setPlaybackState(PlaybackStateCompat.STATE_NONE);
            service.update();
        }
    }

    @PluginMethod
    public void setPlaybackState(PluginCall call) {
        playbackState = call.getString("playbackState", playbackState);

        final boolean playback = playbackState.equals("playing") || playbackState.equals("paused");
        if (startServiceOnlyDuringPlayback && service == null && !conectando && playback) {
            startMediaService();
        } else if (startServiceOnlyDuringPlayback && service != null && !playback) {
            stopMediaService();
        } else if (service != null) {
            updateServicePlaybackState();
        }
        call.resolve();
    }

    private void updateServicePositionState() {
        if (service == null) return;
        service.setDuration(Math.round(duration * 1000));
        service.setPosition(Math.round(position * 1000));
        float playbackSpeed = playbackRate == 0.0 ? (float) 1.0 : (float) playbackRate;
        service.setPlaybackSpeed(playbackSpeed);
        service.update();
    }

    @PluginMethod
    public void setPositionState(PluginCall call) {
        duration = call.getDouble("duration", 0.0);
        position = call.getDouble("position", 0.0);
        playbackRate = call.getFloat("playbackRate", 1.0F);

        if (service != null) updateServicePositionState();
        call.resolve();
    }

    @PluginMethod(returnType = PluginMethod.RETURN_CALLBACK)
    public void setActionHandler(PluginCall call) {
        call.setKeepAlive(true);
        actionHandlers.put(call.getString("action"), call);

        if (service != null) service.updatePossibleActions();
    }

    // ═════════════════════════════════════════════════════════
    // 🎛️ r21/r22 — MODOS DEL PANEL DE LA BURBUJITA: el JS empuja
    // 🔀 aleatorio, 🔁 repetir, volumen y preset de EQ para que
    // el panel nativo repinte al instante (no van a la notificación:
    // eso lo sigue manejando possibleActions del service, fijo).
    // Últimos modos guardados: al (re)conectar el servicio se
    // reenvían (el service arranca con los campos por defecto).
    // ═════════════════════════════════════════════════════════
    private boolean ultimoAleatorio = false;
    private String ultimoRepetir = "off";
    private int ultimoVolumen = -1;
    private String ultimoPresetEq = "";
    private java.util.List<String> presetsEq = new java.util.ArrayList<>();

    @PluginMethod
    public void setModos(PluginCall call) {
        boolean aleatorio = call.getBoolean("aleatorio", false);
        String repetir = call.getString("repetir", "off");
        int volumen = (int) Math.round(call.getDouble("volumen", 50.0));
        String presetEq = call.getString("presetEq", "");

        ultimoAleatorio = aleatorio;
        ultimoRepetir = repetir == null ? "off" : repetir;
        ultimoVolumen = volumen;
        ultimoPresetEq = presetEq == null ? "" : presetEq;

        if (service != null) {
            service.setModos(aleatorio, ultimoRepetir, volumen, ultimoPresetEq);
        }
        call.resolve();
    }

    /** 🎲 r22: la lista de presets viaja una vez desde el JS. */
    @PluginMethod
    public void fijarPresetsEq(PluginCall call) {
        JSArray arr = call.getArray("presets");
        if (arr != null) {
            try {
                java.util.List<String> nombres = new java.util.ArrayList<>();
                for (Object o : arr.toList()) {
                    if (o != null) nombres.add(String.valueOf(o));
                }
                if (!nombres.isEmpty()) presetsEq = nombres;
            } catch (Exception e) {
                Log.w(TAG, "fijarPresetsEq: " + e);
            }
        }
        if (service != null) service.fijarPresetsEq(presetsEq);
        call.resolve();
    }

    /** 🛠️ r22: reenvía los últimos modos tras (re)conectar el service. */
    private void reenviarModos() {
        if (service == null) return;
        try {
            if (!presetsEq.isEmpty()) service.fijarPresetsEq(presetsEq);
            if (ultimoVolumen >= 0) service.setModos(ultimoAleatorio, ultimoRepetir, ultimoVolumen, ultimoPresetEq);
        } catch (Throwable t) {
            Log.w(TAG, "reenviarModos: " + t);
        }
    }

    public boolean hasActionHandler(String action) {
        PluginCall call = actionHandlers.get(action);
        return call != null && !call.getCallbackId().equals(PluginCall.CALLBACK_ID_DANGLING);
    }

    public void actionCallback(String action) {
        actionCallback(action, new JSObject());
    }

    public void actionCallback(String action, JSObject data) {
        PluginCall call = actionHandlers.get(action);
        if (call != null && !call.getCallbackId().equals(PluginCall.CALLBACK_ID_DANGLING)) {
            try {
                data.put("action", action);
                call.resolve(data);
            } catch (Exception e) {
                Log.w(TAG, "actionCallback " + action + ": " + e);
            }
        } else {
            Log.d(TAG, "No handler for action " + action);
        }
    }

    // ═════════════════════════════════════════════════════════
    // 🫧 r19 — BURBUJA FLOTANTE: dos métodos para el JS —
    // chequear/conseguir el permiso «Mostrar sobre otras apps».
    // La burbujita en sí la dibuja el servicio (PowerTrack style).
    // ═════════════════════════════════════════════════════════

    @PluginMethod
    public void permisoEncima(PluginCall call) {
        JSObject res = new JSObject();
        try {
            res.put("concedido", android.provider.Settings.canDrawOverlays(getContext().getApplicationContext()));
        } catch (Throwable t) {
            res.put("concedido", false);
        }
        call.resolve(res);
    }

    @PluginMethod
    public void abrirAjustesEncima(PluginCall call) {
        try {
            Intent intent = new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    android.net.Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve(new JSObject());
        } catch (Exception e) {
            call.reject("No se pudo abrir el ajuste: " + e.getMessage());
        }
    }
}
