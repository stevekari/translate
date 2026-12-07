import axios from 'axios';
import { getApiBaseUrl } from '../utils/apiBaseUrl.js'

const API_BASE_URL = getApiBaseUrl();

const api = axios.create({
  baseURL: API_BASE_URL,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const reqUrl = String(error.config?.url || '');
    const isAuthOrPasswordCheck =
      reqUrl.startsWith('/auth/') ||
      reqUrl.startsWith('/api/auth/') ||
      reqUrl.includes('/users/me/password') ||
      (reqUrl.endsWith('/users/me') && error.config?.method?.toLowerCase() === 'delete');

    // Only redirect to /login on genuine 401 token failures — never on 403 permission checks
    // (such as viewing a non-friend's locked wall or conversation permission guards).
    if (status === 401 && !isAuthOrPasswordCheck && localStorage.getItem('token')) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (window.location.pathname !== '/login' && window.location.pathname !== '/register') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;