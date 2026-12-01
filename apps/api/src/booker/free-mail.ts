/**
 * Consumer mailbox domains. Anyone can register one, so they say nothing about where the booker
 * works and never count as work-email evidence. Exact matches only; extend as reviewers report
 * new ones.
 */
const FREE_MAIL_DOMAINS = new Set([
  "163.com",
  "aol.com",
  "fastmail.com",
  "gmail.com",
  "gmx.com",
  "gmx.net",
  "googlemail.com",
  "hey.com",
  "hotmail.co.uk",
  "hotmail.com",
  "icloud.com",
  "live.com",
  "mac.com",
  "mail.com",
  "me.com",
  "msn.com",
  "outlook.com",
  "pm.me",
  "proton.me",
  "protonmail.com",
  "qq.com",
  "rocketmail.com",
  "tuta.io",
  "tutanota.com",
  "yahoo.co.uk",
  "yahoo.com",
  "yandex.com",
  "yandex.ru",
  "ymail.com",
  "zoho.com",
  "zohomail.com",
])

export function isFreeMailDomain(domain: string) {
  return FREE_MAIL_DOMAINS.has(domain.toLowerCase())
}
