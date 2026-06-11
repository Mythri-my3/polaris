import React, { createContext, useContext, useState, useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import axios from 'axios';

// 1. Configure default Axios API URL targeting local FastAPI backend
// Note: In local simulator, localhost works. For physical devices on the same Wi-Fi,
// this should be updated to your machine's local IP address (e.g. 192.168.x.x).
export const API_URL = "http://192.168.0.178:8000";
axios.defaults.baseURL = API_URL;

// 2. Auth Context
interface AuthContextType {
  token: string | null;
  isAuthenticated: boolean;
  login: (token: str) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType>({
  token: null,
  isAuthenticated: false,
  login: () => {},
  logout: () => {},
});

export const useAuth = () => useContext(AuthContext);

const queryClient = new QueryClient();

export default function RootLayout() {
  const [token, setToken] = useState<string | null>(null);
  const router = useRouter();
  const segments = useSegments();

  const login = (newToken: string) => {
    setToken(newToken);
    axios.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
  };

  const logout = () => {
    setToken(null);
    delete axios.defaults.headers.common['Authorization'];
    router.replace('/(auth)/login');
  };

  // Auth Guard Redirection Logic
  useEffect(() => {
    const inAuthGroup = segments[0] === '(auth)';
    const authenticated = !!token;

    if (!authenticated && !inAuthGroup) {
      // Redirect to login if not authenticated and not in auth screens
      router.replace('/(auth)/login');
    } else if (authenticated && inAuthGroup) {
      // Redirect to dashboard if authenticated but trying to access auth screens
      router.replace('/(tabs)');
    }
  }, [token, segments]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{ token, isAuthenticated: !!token, login, logout }}>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: {
              backgroundColor: '#0D0D0E',
            },
            headerTintColor: '#F1F1F3',
            contentStyle: {
              backgroundColor: '#0D0D0E',
            },
            headerShadowVisible: false,
          }}
        >
          <Stack.Screen name="(auth)" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="conversation/[id]" options={{ title: 'Conversation details' }} />
        </Stack>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
