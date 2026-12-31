/** 申请、审核里能直接给用户看的原因 */
export class MarketInvalidError extends Error {}
export class MarketForbiddenError extends Error {}
/** 要动的那一份已经变了 */
export class MarketChangedError extends Error {}
