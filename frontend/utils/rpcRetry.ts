// Retry logic with exponential backoff for RPC calls
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries = 5,
  initialDelay = 500
): Promise<T> {
  let lastError: Error | null = null;
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      
      // Check if it's a rate limit error
      const errorMessage = error?.message || String(error);
      const isRateLimit = 
        errorMessage.includes('429') || 
        errorMessage.includes('rate limit') ||
        errorMessage.includes('Too many requests');
      
      // Check if it's a 403 (might be temporary)
      const isForbidden = errorMessage.includes('403');
      
      // Only retry on rate limits and 403s
      if (!isRateLimit && !isForbidden) {
        throw error;
      }
      
      // Don't retry on last attempt
      if (attempt === maxRetries - 1) {
        throw error;
      }
      
      // Exponential backoff with jitter
      const delay = initialDelay * Math.pow(2, attempt) + Math.random() * 100;
      console.log(`Rate limit hit, retrying in ${Math.round(delay)}ms (attempt ${attempt + 1}/${maxRetries})...`);
      
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  
  throw lastError || new Error('Max retries exceeded');
}
