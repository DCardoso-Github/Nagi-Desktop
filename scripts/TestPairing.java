package local.nagi.immersao;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.zip.*;

public final class TestPairing implements Pairing.Device {
    boolean received, sent;
    public void receive(InputStream in,long n)throws Exception{
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        Pairing.copy(in,b,n);
        try(ZipInputStream zip=new ZipInputStream(new ByteArrayInputStream(b.toByteArray()))){
            if(!"nagi.json".equals(zip.getNextEntry().getName()))throw new IOException();
            String json=new String(zip.readAllBytes(),StandardCharsets.UTF_8);
            if(!json.contains("nagi/1"))throw new IOException();
            received=true;
        }
    }
    public File send()throws Exception{
        File f=File.createTempFile("nagi-device",".nagi");
        try(ZipOutputStream z=new ZipOutputStream(new FileOutputStream(f))){
            z.putNextEntry(new ZipEntry("nagi.json"));
            z.write(("{\"format\":\"nagi/1\",\"delta\":true,\"sessions\":[{\"work\":\"fixture\",\"id\":\"abc\",\"stamp\":1560000000000,\"seconds\":45,\"note\":\"Android\",\"manual\":0}],\"reviews\":[{\"id\":\"r1\",\"card\":\"c1\",\"stamp\":1560000000000,\"grade\":3,\"duration\":720,\"interval\":1,\"due\":0,\"stability\":0,\"difficulty\":0,\"fast\":0}]}").getBytes(StandardCharsets.UTF_8));
            z.closeEntry();
        }
        return f;
    }
    public void confirm(){sent=true;}
    public static void main(String[] args)throws Exception{
        TestPairing t=new TestPairing();
        Pairing.transfer(args[0],t);
        if(t.received!=args[1].equals("send")||t.sent!=args[1].equals("receive"))throw new IOException();
    }
}
