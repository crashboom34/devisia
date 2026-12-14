using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

public static class ScannerFake
{
    private static string ConfigPath(string[] args)
    {
        foreach (string value in args)
        {
            const string prefix = "--config-file=";
            if (value.StartsWith(prefix, StringComparison.Ordinal))
                return value.Substring(prefix.Length).Trim('"');
        }
        return string.Empty;
    }

    public static int Main(string[] args)
    {
        string image = Path.GetFileName(Process.GetCurrentProcess().MainModule.FileName).ToLowerInvariant();
        string config = ConfigPath(args);
        string runtime = string.IsNullOrEmpty(config) ? Environment.CurrentDirectory : Path.GetDirectoryName(config);

        if (image == "freshclam.exe")
        {
            File.WriteAllText(Path.Combine(runtime, "freshclam.called"), DateTime.UtcNow.ToString("o"));
            if (File.Exists(Path.Combine(runtime, "freshclam.hang"))) Thread.Sleep(30000);
            return File.Exists(Path.Combine(runtime, "freshclam.fail")) ? 2 : 0;
        }

        if (image == "clamdscan.exe")
        {
            foreach (string value in args)
            {
                if (value == "--version")
                {
                    Console.WriteLine("ClamAV 1.5.5/28210/" +
                        DateTime.UtcNow.ToString("ddd MMM dd HH:mm:ss yyyy", CultureInfo.InvariantCulture));
                    return 0;
                }
            }
            using (Stream input = Console.OpenStandardInput()) input.CopyTo(Stream.Null);
            Console.WriteLine("stream: OK");
            return 0;
        }

        if (image != "clamd.exe") return 3;
        int port = 23312;
        foreach (string line in File.ReadAllLines(config))
        {
            if (line.StartsWith("TCPSocket ", StringComparison.Ordinal))
                port = int.Parse(line.Substring("TCPSocket ".Length), CultureInfo.InvariantCulture);
        }
        if (File.Exists(Path.Combine(runtime, "clamd.delay"))) Thread.Sleep(2000);
        TcpListener listener = new TcpListener(IPAddress.Loopback, port);
        listener.Start();
        try
        {
            while (true)
            {
                using (TcpClient client = listener.AcceptTcpClient())
                using (NetworkStream stream = client.GetStream())
                {
                    byte[] buffer = new byte[64];
                    int count = stream.Read(buffer, 0, buffer.Length);
                    string command = Encoding.ASCII.GetString(buffer, 0, count);
                    if (command.StartsWith("SHUTDOWN", StringComparison.Ordinal)) return 0;
                }
            }
        }
        finally { listener.Stop(); }
    }
}
