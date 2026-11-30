import { AuthResponse } from '@fresherflow/types';
import { apiClient } from './core';

// Auth API calls
export const authApi = {
    sendOtp: (email: string) =>
        apiClient('/api/auth/otp/send', {
            method: 'POST',
            body: JSON.stringify({ email })
        }),

    verifyOtp: (email: string, code: string, source?: string, ref?: string) =>
        apiClient<AuthResponse>('/api/auth/otp/verify', {
            method: 'POST',
            body: JSON.stringify({ email, code, source, ref })
        }),

    googleLogin: (token: string, source?: string, ref?: string) =>
        apiClient<AuthResponse>('/api/auth/google', {
            method: 'POST',
            body: JSON.stringify({ token, source, ref })
        }),

    logout: async () => {
        await fetch('/api/auth/logout', { method: 'POST' });
    },

    me: () => apiClient('/api/auth/me'),

    myPermissions: () =>
        apiClient<{ roles: string[]; permissions: string[] }>('/api/auth/permissions'),

    handshake: async (idToken: string, ref?: string) => {
        return apiClient<AuthResponse>('/api/auth/handshake', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${idToken}`
            },
            body: JSON.stringify({ ref })
        });
    }
};
