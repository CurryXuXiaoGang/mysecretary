## 1. Fix 402 error handling in sendMessage()

- [x] 1.1 In `frontend/lib/services/api_service.dart`, wrap the `sendMessage()` stream body in a try/catch for `DioException`; when `e.response?.statusCode == 402`, yield `{'type': 'error', 'code': 'INSUFFICIENT_CREDITS'}` and return — verify by simulating a 402 response (set balance to 0) and confirming the stream emits the error event instead of throwing
- [x] 1.2 Verify the `_InsufficientCreditsBanner` appears in the chat UI when a message is sent with zero balance — confirm by sending a message as a user with no credits and observing the banner is displayed
