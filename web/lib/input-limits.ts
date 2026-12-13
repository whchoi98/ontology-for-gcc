// Length limits the API enforces on free-text input (Pydantic `Field(max_length=…)`).
// The forms set them as `maxLength`, so an over-long value never leaves the
// browser only to come back as a raw 422. `tests/api/test_web_contract.py`
// fails when a value here and its API field drift apart.

/** `ChatRequest.message` — api/routers/chat.py (`MESSAGE_MAX_CHARS`). */
export const CHAT_MSG_MAX = 4000;
/** `SearchRequest.query` — api/routers/search.py (`QUERY_MAX_CHARS`). */
export const SEARCH_QUERY_MAX = 500;
/** `CorrRequest.nl_query` — api/routers/weather.py (`NL_QUERY_MAX_CHARS`). */
export const WEATHER_QUESTION_MAX = 500;
/** `CheckRequest.marketing_action` — api/routers/compliance.py (`ACTION_MAX_CHARS`). */
export const COMPLIANCE_ACTION_MAX = 500;
/** `cust_id` of one customer — api/routers/journey.py and external_signal.py (`CUST_ID_MAX_CHARS`). */
export const CUST_ID_MAX = 64;
