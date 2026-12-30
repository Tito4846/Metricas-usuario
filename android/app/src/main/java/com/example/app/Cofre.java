package com.example.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Guarda un texto cifrado (AES-256-GCM) con una llave del Keystore de Android, que nunca sale del
 * celular: ni otra app ni quien copie los archivos lo puede abrir.
 */
@CapacitorPlugin(name = "Cofre")
public class Cofre extends Plugin {

    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String LLAVE = "gestor-metricas";
    private static final String DATOS = "datos";
    private static final int IV = 12;

    @PluginMethod
    public void guardar(PluginCall call) {
        String valor = call.getString("valor");
        if (valor == null) {
            call.reject("Falta el valor.");
            return;
        }
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, llave());
            byte[] iv = c.getIV();
            byte[] cifrado = c.doFinal(valor.getBytes(StandardCharsets.UTF_8));
            byte[] todo = new byte[iv.length + cifrado.length];
            System.arraycopy(iv, 0, todo, 0, iv.length);
            System.arraycopy(cifrado, 0, todo, iv.length, cifrado.length);
            if (!archivo().edit().putString(DATOS, Base64.encodeToString(todo, Base64.NO_WRAP)).commit()) throw new GeneralSecurityException();
            call.resolve();
        } catch (Exception e) {
            call.reject("El celular no pudo guardar los datos.");
        }
    }

    /** `valor` es null si no hay nada, o si la llave ya no sirve (por ejemplo, datos pasados de otro celular). */
    @PluginMethod
    public void leer(PluginCall call) {
        String guardado = archivo().getString(DATOS, null);
        String valor = null;
        if (guardado != null) {
            try {
                byte[] todo = Base64.decode(guardado, Base64.NO_WRAP);
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.DECRYPT_MODE, llave(), new GCMParameterSpec(128, todo, 0, IV));
                valor = new String(c.doFinal(todo, IV, todo.length - IV), StandardCharsets.UTF_8);
            } catch (Exception e) {
                valor = null;
            }
        }
        JSObject r = new JSObject();
        r.put("valor", valor == null ? JSObject.NULL : valor);
        call.resolve(r);
    }

    @PluginMethod
    public void borrar(PluginCall call) {
        try {
            if (!archivo().edit().clear().commit()) throw new GeneralSecurityException();
            KeyStore k = KeyStore.getInstance(KEYSTORE);
            k.load(null);
            k.deleteEntry(LLAVE);
            call.resolve();
        } catch (Exception e) {
            call.reject("El celular no pudo borrar los datos.");
        }
    }

    private SharedPreferences archivo() {
        return getContext().getSharedPreferences("cofre", Context.MODE_PRIVATE);
    }

    private SecretKey llave() throws Exception {
        KeyStore k = KeyStore.getInstance(KEYSTORE);
        k.load(null);
        SecretKey existente = (SecretKey) k.getKey(LLAVE, null);
        if (existente != null) return existente;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        g.init(
            new KeyGenParameterSpec.Builder(LLAVE, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return g.generateKey();
    }
}
