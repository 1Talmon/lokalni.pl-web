/** Link do apki w App Store; `ct` = kampania w App Store Connect → Analytics → Campaigns, `pt` = token dostawcy. */
export const APP_STORE_BASE = 'https://apps.apple.com/pl/app/mylokalni/id6788702057?l=pl&mt=8&pt=129137868';

export function appStoreUrl(campaign: string): string {
    return `${APP_STORE_BASE}&ct=${encodeURIComponent(campaign)}`;
}
