import axios from 'axios';

/**
 * API Service for MongoDB Murder Mystery
 * Centralizes all API calls and configuration
 */

// Get API configuration from environment variables (build-time, no fallbacks:
// a missing value must fail loudly instead of shipping a stale URL or key)
const API_BASE_URL = import.meta.env.VITE_MMM_API_BASE_URL;
const API_KEY = import.meta.env.VITE_MMM_API_KEY;

if (!API_BASE_URL || !API_KEY) {
  console.error(
    '[API] VITE_MMM_API_BASE_URL and VITE_MMM_API_KEY must be set at build time. See .env.example.'
  );
}

// The agent streams over AG-UI (POST /agent/run) through @ag-ui/client, which does its own fetch: it needs the URL and key, not axios.
export const AGENT_RUN_URL = `${String(API_BASE_URL || '').replace(/\/+$/, '')}/agent/run`;
export const AGENT_API_KEY = API_KEY;

// Create axios instance with default configuration
const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000, // 30 seconds
  headers: {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'x-api-key': API_KEY
  }
});

// Request interceptor for logging (development only)
apiClient.interceptors.request.use(
  (config) => {
    if (import.meta.env.DEV) {
      console.log(`[API] ${config.method?.toUpperCase()} ${config.url}`, config.params || config.data);
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor for error handling
apiClient.interceptors.response.use(
  (response) => {
    return response;
  },
  (error) => {
    // Handle different error scenarios
    if (error.response) {
      // Server responded with error status
      const { status, data } = error.response;

      // Check for HTML response (misconfigured endpoint)
      if (typeof data === 'string' && data.toLowerCase().includes('<!doctype html')) {
        error.userMessage = 'The API endpoint is misconfigured. Please contact support.';
      } else if (data?.err || data?.error) {
        error.userMessage = data.err || data.error;
      } else {
        error.userMessage = getErrorMessageForStatus(status);
      }
    } else if (error.request) {
      // Request made but no response received
      error.userMessage = 'Unable to reach the server. Please check your internet connection.';
    } else {
      // Something else happened
      error.userMessage = 'An unexpected error occurred. Please try again.';
    }

    if (import.meta.env.DEV) {
      console.error('[API Error]', error);
    }

    return Promise.reject(error);
  }
);

/**
 * Get user-friendly error message for HTTP status codes
 */
function getErrorMessageForStatus(status) {
  const messages = {
    400: 'Invalid request. Please check your input.',
    401: 'Authentication failed. Please refresh the page.',
    403: 'Access denied.',
    404: 'Resource not found.',
    408: 'Request timeout. Please try again.',
    429: 'Too many requests. Please slow down and try again in a minute.',
    500: 'Server error. Please try again later.',
    503: 'Service temporarily unavailable. Please try again later.'
  };

  return messages[status] || `An error occurred (${status}). Please try again.`;
}

/**
 * API Service Methods
 */
export const apiService = {
  /**
   * Execute a MongoDB query
   * @param {string} query - The MongoDB query string
   * @param {string} language - Query language (default: 'mongosh')
   * @returns {Promise<any>} Query results
   */
  async executeQuery(query, language = 'mongosh') {
    const response = await apiClient.get('/eval', {
      params: { query, language }
    });
    return response.data;
  },

  /**
   * Last known status of each service (refreshed by the API at most once an hour)
   * @returns {Promise<{overall: string, checkedAt: string, services: Array}>}
   */
  async getStatus() {
    const response = await apiClient.get('/status', { timeout: 15000 });
    return response.data;
  },

  /**
   * Check API health
   * @returns {Promise<{status: string, timestamp: string}>}
   */
  async checkHealth() {
    // Health endpoint doesn't require API key
    const response = await axios.get(`${API_BASE_URL}/health`, {
      timeout: 5000
    });
    return response.data;
  }
};

export default apiService;
