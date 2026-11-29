/**
 * Lusy native secure-storage bridge.
 *
 * Android only. This module deliberately refuses to use the plugin's web
 * implementation because that implementation stores values unencrypted in
 * localStorage. The LLM settings migration must await this bridge before
 * credentials are read or written.
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

const PREFIX_READY = SecureStorage.setKeyPrefix('lusy_');

function assertAndroid() {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
        throw new Error(
            'Lusy secure storage is available only inside the native Android app.'
        );
    }
}

export const LusySecureStorage = Object.freeze({
    async get(key) {
        assertAndroid();
        await PREFIX_READY;
        return SecureStorage.get(key);
    },

    async set(key, value) {
        assertAndroid();
        await PREFIX_READY;
        return SecureStorage.set(key, value);
    },

    async remove(key) {
        assertAndroid();
        await PREFIX_READY;
        return SecureStorage.remove(key);
    },
});

const LusyNativeHttp = Object.freeze({
    async fetch(url, options = {}) {
        assertAndroid();
        let data;
        if (options.body != null) {
            try {
                data = JSON.parse(options.body);
            } catch (_) {
                data = options.body;
            }
        }
        const response = await CapacitorHttp.request({
            url,
            method: options.method || 'GET',
            headers: options.headers || {},
            data,
            connectTimeout: 30000,
            readTimeout: 180000,
        });
        const payload = response.data;
        const text = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
        return {
            ok: response.status >= 200 && response.status < 300,
            status: response.status,
            statusText: '',
            text: async () => text,
            json: async () => typeof payload === 'string' ? JSON.parse(payload) : payload,
        };
    },
});

if (
    typeof window !== 'undefined' &&
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android'
) {
    window.LusyIsNative = true;
    window.LusySecureStorage = LusySecureStorage;
    window.LusyNativeHttp = LusyNativeHttp;
}
