/**
 * Lusy native secure-storage bridge.
 *
 * Android only. This module deliberately refuses to use the plugin's web
 * implementation because that implementation stores values unencrypted in
 * localStorage. The LLM settings migration must await this bridge before
 * credentials are read or written.
 */
import { Capacitor } from '@capacitor/core';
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

if (
    typeof window !== 'undefined' &&
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android'
) {
    window.LusySecureStorage = LusySecureStorage;
}
