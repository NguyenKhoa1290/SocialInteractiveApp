using MediaService.Api.Services;

const string source = "https://playlist.example/tivi/index.php?u=test&p=test";
const string numeric = "0123456789abcdef0123456789abcdef:1123456789abcdef0123456789abcdef";
const string alphabetic = "abcdef0123456789abcdef0123456789:abcdef0123456789abcdef0123456789";

static M3uEntry Parse(string license) => M3uPlaylist.Parse(
    $"#EXTM3U\n#EXTINF:-1 group-title=\"Test\",Test channel\n" +
    "#KODIPROP:inputstream.adaptive.license_type=clearkey\n" +
    $"#KODIPROP:inputstream.adaptive.license_key={license}\n" +
    "stream.mpd\n", source).Single();

static void Check(bool result, string description)
{
    if (!result) throw new InvalidOperationException(description);
    Console.WriteLine($"PASS {description}");
}

Check(Parse(numeric).LicenseKey == numeric, "Digit-leading KID remains raw key data");
Check(Parse(alphabetic).LicenseKey == alphabetic, "Letter-leading KID remains raw key data");
var pairs = numeric + "," + alphabetic;
Check(Parse(pairs).LicenseKey == pairs, "Multiple key pairs remain intact");
const string json = "{\"keys\":[{\"kid\":\"test\",\"k\":\"test\"}]}";
Check(Parse(json).LicenseKey == json, "Inline JSON remains data rather than a relative URL");
Check(Parse("../keys.json").LicenseKey == "https://playlist.example/keys.json", "Relative license URL still resolves");
Check(Parse("https://keys.example/key?id=1").LicenseKey == "https://keys.example/key?id=1", "Absolute license URL remains intact");
Check(Parse(numeric).Url == "https://playlist.example/tivi/stream.mpd", "Stream URL still resolves independently");
Check(Parse(numeric).LicenseType == "clearkey", "Key stays attached to channel metadata");
