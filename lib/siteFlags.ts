// Turns the public articles site (/articles and every article page) on or off.
//
// false = inactive: every /articles page answers "not found", the article sitemaps are empty, and
// robots.txt asks search engines to stay away. Nothing is deleted: the article files, pages and
// code are all still here. To bring the public site back, change this to true and deploy.
export const PUBLIC_SITE_ENABLED = false
