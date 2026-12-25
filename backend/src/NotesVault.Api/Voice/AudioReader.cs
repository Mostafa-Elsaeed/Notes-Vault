using System.Buffers.Binary;
using Concentus;

namespace NotesVault.Api.Voice;

/// <summary>
/// Reads speech as 16 kHz mono samples. It knows the two formats that the browser sends: WebM with Opus, as it records,
/// and plain WAV, into which it converts every other kind of file.
/// </summary>
public sealed class AudioReader(Stream stream)
{
	public const int SampleRate = 16000;

	/// <summary>The longest Opus packet is 120 ms.</summary>
	private const int MaxFrame = SampleRate * 120 / 1000;

	/// <summary>How much of the file has been read, from 0 to 1.</summary>
	public double Progress => stream.Length == 0 ? 1 : (double)stream.Position / stream.Length;

	public static bool IsSupported(ReadOnlySpan<byte> start) =>
		start.StartsWith((ReadOnlySpan<byte>)[0x1A, 0x45, 0xDF, 0xA3]) || (start.Length >= 12 && start.StartsWith("RIFF"u8) && start[8..].StartsWith("WAVE"u8));

	public IEnumerable<float[]> Read()
	{
		var start = new byte[12];
		var read = stream.ReadAtLeast(start, start.Length, throwOnEndOfStream: false);
		stream.Position = 0;
		if (!IsSupported(start.AsSpan(0, read)))
		{
			throw new InvalidDataException("This is not a recording that can be read.");
		}

		return start[0] == (byte)'R' ? ReadWav() : ReadWebM();
	}

	// ---------- WAV ----------

	private IEnumerable<float[]> ReadWav()
	{
		stream.Position = 12;
		var header = new byte[8];
		while (stream.ReadAtLeast(header, 8, false) == 8)
		{
			var size = BinaryPrimitives.ReadUInt32LittleEndian(header.AsSpan(4));
			if (header.AsSpan(0, 4).SequenceEqual("fmt "u8))
			{
				var format = new byte[16];
				stream.ReadExactly(format);
				if (BinaryPrimitives.ReadInt16LittleEndian(format) != 1 || BinaryPrimitives.ReadInt16LittleEndian(format.AsSpan(2)) != 1
					|| BinaryPrimitives.ReadInt32LittleEndian(format.AsSpan(4)) != SampleRate || BinaryPrimitives.ReadInt16LittleEndian(format.AsSpan(14)) != 16)
				{
					throw new InvalidDataException("A WAV file must have one channel of 16 bits at 16 kHz.");
				}

				stream.Position += size - 16;
			}
			else if (header.AsSpan(0, 4).SequenceEqual("data"u8))
			{
				var end = Math.Min(stream.Length, stream.Position + size);
				var bytes = new byte[SampleRate * 2];
				while (stream.Position < end)
				{
					var count = stream.ReadAtLeast(bytes.AsSpan(0, (int)Math.Min(bytes.Length, end - stream.Position)), 2, false) / 2;
					if (count == 0)
					{
						yield break;
					}

					var samples = new float[count];
					for (var i = 0; i < count; i++)
					{
						samples[i] = BinaryPrimitives.ReadInt16LittleEndian(bytes.AsSpan(i * 2)) / 32768f;
					}

					yield return samples;
				}

				yield break;
			}
			else
			{
				stream.Position += size + (size & 1);
			}
		}
	}

	// ---------- WebM ----------

	private const uint Segment = 0x18538067, Cluster = 0x1F43B675, Tracks = 0x1654AE6B, TrackEntry = 0xAE, BlockGroup = 0xA0;
	private const uint TrackNumber = 0xD7, CodecId = 0x86, SimpleBlock = 0xA3, Block = 0xA1;

	/// <summary>
	/// Goes through the elements in order. The ones that hold others are simply entered, so it does not matter that a
	/// browser leaves their sizes open while it records.
	/// </summary>
	private IEnumerable<float[]> ReadWebM()
	{
		OpusCodecFactory.AttemptToUseNativeLibrary = false;
		using var decoder = OpusCodecFactory.CreateDecoder(SampleRate, 1);
		var output = new float[MaxFrame];
		long track = -1, opus = -1;
		while (ReadId() is { } id && ReadSize() is { } size)
		{
			if (id is Segment or Cluster or Tracks or TrackEntry or BlockGroup)
			{
				continue;
			}

			// The end is missing when the recording was cut off: what is there still counts.
			if (size > stream.Length - stream.Position)
			{
				yield break;
			}

			if (id is not (TrackNumber or CodecId or SimpleBlock or Block))
			{
				stream.Position += size;
				continue;
			}

			var data = new byte[size];
			stream.ReadExactly(data);
			if (id == TrackNumber)
			{
				track = data.Aggregate(0L, (n, b) => (n << 8) | b);
			}
			else if (id == CodecId)
			{
				opus = opus < 0 && data.AsSpan().StartsWith("A_OPUS"u8) ? track : opus;
			}
			else if (data.Length > 4 && data[0] == (0x80 | opus) && Decode(decoder, data, output) is { Length: > 0 } samples)
			{
				yield return samples;
			}
		}

		if (opus < 0)
		{
			throw new InvalidDataException("This recording has no sound that can be read.");
		}
	}

	/// <param name="block">Track number, time (2 bytes), flags, then one Opus packet.</param>
	private static float[] Decode(IOpusDecoder decoder, byte[] block, float[] output)
	{
		if ((block[3] & 0x06) != 0)
		{
			throw new InvalidDataException("This kind of WebM file is not supported.");
		}

		try
		{
			return output[..decoder.Decode(block.AsSpan(4), output, MaxFrame, false)];
		}
		catch (OpusException)
		{
			return []; // one damaged packet, 20 to 60 ms of sound
		}
	}

	private uint? ReadId()
	{
		var first = stream.ReadByte();
		if (first <= 0)
		{
			return null;
		}

		var length = System.Numerics.BitOperations.LeadingZeroCount((uint)first) - 24;
		var id = (uint)first;
		for (var i = 0; i < length; i++)
		{
			var next = stream.ReadByte();
			if (next < 0 || length > 3)
			{
				return null;
			}

			id = (id << 8) | (uint)next;
		}

		return id;
	}

	private long? ReadSize()
	{
		var first = stream.ReadByte();
		if (first <= 0)
		{
			return null;
		}

		var length = System.Numerics.BitOperations.LeadingZeroCount((uint)first) - 24;
		long size = first & (0x7F >> length);
		for (var i = 0; i < length; i++)
		{
			var next = stream.ReadByte();
			if (next < 0)
			{
				return null;
			}

			size = (size << 8) | (uint)next;
		}

		return size;
	}
}
