using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;

namespace Rinse
{
    /// <summary>
    /// Opens short share links (like reddit.com/r/x/s/AbC123) to find the real address.
    /// No cookies, so nothing ties the visit to you except your IP address.
    /// </summary>
    public sealed class LinkExpander
    {
        private const string UserAgent =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

        private static readonly HttpClient Client = new HttpClient(new HttpClientHandler
        {
            UseCookies = false,
            AllowAutoRedirect = true,
            MaxAutomaticRedirections = 10,
        })
        {
            Timeout = TimeSpan.FromSeconds(10),
        };

        /// <summary>Returns [short link: final address] for the links that opened.</summary>
        public async Task<Dictionary<string, string>> Expand(IEnumerable<string> links)
        {
            var results = await Task.WhenAll(links.Select(Open)).ConfigureAwait(false);
            return results.Where(r => r.Value != null).ToDictionary(r => r.Key, r => r.Value);
        }

        private static async Task<KeyValuePair<string, string>> Open(string link)
        {
            try
            {
                using (var request = new HttpRequestMessage(HttpMethod.Get, link))
                {
                    request.Headers.TryAddWithoutValidation("User-Agent", UserAgent);
                    request.Headers.TryAddWithoutValidation("Accept", "text/html,application/xhtml+xml");
                    using (var response = await Client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead).ConfigureAwait(false))
                    {
                        return new KeyValuePair<string, string>(link, response.RequestMessage.RequestUri.AbsoluteUri);
                    }
                }
            }
            catch (Exception)
            {
                return new KeyValuePair<string, string>(link, null); // offline, timed out, or refused: leave it as is
            }
        }
    }
}
