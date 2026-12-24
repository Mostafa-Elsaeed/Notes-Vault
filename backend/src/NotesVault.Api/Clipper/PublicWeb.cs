using System.Net;
using System.Net.Sockets;

namespace NotesVault.Api.Clipper;

/// <summary>Connects to the public internet only: users choose the address, and must not reach the server's own network.</summary>
public static class PublicWeb
{
	public class BlockedException() : IOException("The address is not on the public internet.");

	/// <param name="allowPrivate">For servers whose users may clip from the local network, too.</param>
	public static SocketsHttpHandler CreateHandler(bool allowPrivate) => new()
	{
		AutomaticDecompression = DecompressionMethods.All,
		ConnectTimeout = TimeSpan.FromSeconds(10),
		MaxAutomaticRedirections = 8,
		UseCookies = false, // they would be shared by all users
		UseProxy = false, // a proxy would connect on its own, past the check below
		ConnectCallback = async (context, ct) =>
		{
			// The very addresses that are checked are connected to, so a name that changes its answer gains nothing.
			// This runs for every connection, redirects included.
			var addresses = await Dns.GetHostAddressesAsync(context.DnsEndPoint.Host, ct);
			var usable = allowPrivate ? addresses : addresses.Where(IsPublic).ToArray();
			if (usable.Length == 0)
			{
				throw new BlockedException();
			}

			var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
			try
			{
				await socket.ConnectAsync(usable, context.DnsEndPoint.Port, ct);
				return new NetworkStream(socket, ownsSocket: true);
			}
			catch
			{
				socket.Dispose();
				throw;
			}
		},
	};

	private static readonly IPNetwork[] NotPublic =
	[
		IPNetwork.Parse("0.0.0.0/8"),
		IPNetwork.Parse("10.0.0.0/8"),
		IPNetwork.Parse("100.64.0.0/10"), // carrier-grade NAT, also Tailscale
		IPNetwork.Parse("127.0.0.0/8"),
		IPNetwork.Parse("169.254.0.0/16"), // link-local, also cloud metadata services
		IPNetwork.Parse("172.16.0.0/12"),
		IPNetwork.Parse("192.0.0.0/24"),
		IPNetwork.Parse("192.0.2.0/24"),
		IPNetwork.Parse("192.88.99.0/24"),
		IPNetwork.Parse("192.168.0.0/16"),
		IPNetwork.Parse("198.18.0.0/15"),
		IPNetwork.Parse("198.51.100.0/24"),
		IPNetwork.Parse("203.0.113.0/24"),
		IPNetwork.Parse("224.0.0.0/3"), // multicast, reserved, broadcast
		// Inside the public IPv6 range:
		IPNetwork.Parse("2001::/23"), // Teredo and other special uses
		IPNetwork.Parse("2001:db8::/32"),
		IPNetwork.Parse("2002::/16"), // 6to4: wraps an IPv4 address
	];

	private static readonly IPNetwork PublicV6 = IPNetwork.Parse("2000::/3");

	public static bool IsPublic(IPAddress address)
	{
		if (address.IsIPv4MappedToIPv6)
		{
			address = address.MapToIPv4();
		}

		return (address.AddressFamily == AddressFamily.InterNetwork || PublicV6.Contains(address))
			&& !NotPublic.Any(n => n.Contains(address));
	}
}
