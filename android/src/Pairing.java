package local.nagi.immersao;

import java.net.*;
import java.io.*;
import javax.net.ssl.*;
import java.security.MessageDigest;
import java.security.cert.*;
import java.util.Locale;

/** A single desktop-issued code pins this session's TLS certificate and authorizes one transfer. */
final class Pairing {
    static void copy(InputStream in,OutputStream out,long size) throws IOException {
        byte[] bytes=new byte[131072];
        while(size>0){
            int n=in.read(bytes,0,(int)Math.min(bytes.length,size));
            if(n<0) throw new EOFException("Transferência incompleta.");
            out.write(bytes,0,n);
            size-=n;
        }
    }
    interface Device {
        void receive(InputStream in,long len) throws Exception;
        File send() throws Exception;
        void confirm() throws Exception;
    }
    static void transfer(String connection, Device device) throws Exception {
        String[] parts=connection.trim().toLowerCase(Locale.ROOT).split("[:\\s-]+");
        if(parts.length!=4 || !parts[0].matches("[0-9.]+") || !parts[2].matches("[a-f0-9]{16}") || !parts[3].matches("[a-f0-9]{10}"))
            throw new IOException("Confira o endereço e o código mostrados no computador.");
        InetAddress host=InetAddress.getByName(parts[0]);
        if(!host.isSiteLocalAddress() && !host.isLoopbackAddress()) throw new IOException("Use a mesma rede local.");
        SSLContext context=SSLContext.getInstance("TLS");
        context.init(null,new TrustManager[]{new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            public void checkClientTrusted(X509Certificate[] chain,String type) throws CertificateException{throw new CertificateException();}
            public void checkServerTrusted(X509Certificate[] chain,String type) throws CertificateException{
                if(chain==null || chain.length!=1)throw new CertificateException("Certificado inválido");
                chain[0].checkValidity();
                try{
                    byte[] digest=MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
                    StringBuilder pin=new StringBuilder();
                    for(int i=0;i<8;i++) pin.append(String.format(Locale.ROOT,"%02x",digest[i]));
                    if(!pin.toString().equals(parts[2]))throw new CertificateException("O código pertence a outro computador.");
                }catch(java.security.NoSuchAlgorithmException e){throw new CertificateException(e);}
            }
        }},null);
        try(SSLSocket s=(SSLSocket)context.getSocketFactory().createSocket()){
            s.connect(new InetSocketAddress(host,Integer.parseInt(parts[1])),10000);
            s.setSoTimeout(120000);
            s.startHandshake();
            DataOutputStream out=new DataOutputStream(s.getOutputStream());
            DataInputStream in=new DataInputStream(s.getInputStream());
            out.writeBytes(parts[3]);out.flush();
            long length=in.readLong();
            if(length>0){
                device.receive(in,length);
                out.writeByte(1);out.flush();
            }else if(length==0){
                File zip=device.send();
                try(FileInputStream f=new FileInputStream(zip)){
                    out.writeLong(zip.length());copy(f,out,zip.length());out.flush();
                    if(in.read()!=1)throw new IOException("O computador não confirmou o envio.");
                    device.confirm();
                }finally{zip.delete();}
            }else throw new IOException("Tamanho de arquivo inválido.");
        }
    }
}