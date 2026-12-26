package com.cosine.dental.biz.media;

import java.io.InputStream;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

import com.cosine.dental.common.BizException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.aliyun.sdk.service.oss2.OSSClient;
import com.aliyun.sdk.service.oss2.PresignOptions;
import com.aliyun.sdk.service.oss2.credentials.StaticCredentialsProvider;
import com.aliyun.sdk.service.oss2.exceptions.ServiceException;
import com.aliyun.sdk.service.oss2.models.DeleteObjectRequest;
import com.aliyun.sdk.service.oss2.models.GetObjectRequest;
import com.aliyun.sdk.service.oss2.models.GetObjectResult;
import com.aliyun.sdk.service.oss2.models.HeadObjectRequest;
import com.aliyun.sdk.service.oss2.models.HeadObjectResult;
import com.aliyun.sdk.service.oss2.models.PresignResult;
import com.aliyun.sdk.service.oss2.models.PutObjectRequest;

/**
 * 阿里云 OSS 封装（V2.47）：仅做预签名上传/下载、HeadObject 校验与删除。
 * <p>凭证只在服务端；未配置 AK/SK 或关闭开关时 {@link #enabled()} 为 false，上层走本地降级。</p>
 */
@Service
public class OssService {

    private static final Logger log = LoggerFactory.getLogger(OssService.class);

    @Value("${app.oss.enabled:true}")
    private boolean enabled;

    @Value("${app.oss.region:cn-beijing}")
    private String region;

    @Value("${app.oss.endpoint:oss-cn-beijing.aliyuncs.com}")
    private String endpoint;

    @Value("${app.oss.bucket:}")
    private String bucket;

    @Value("${app.oss.access-key-id:}")
    private String accessKeyId;

    @Value("${app.oss.access-key-secret:}")
    private String accessKeySecret;

    @Value("${app.oss.prefix:media}")
    private String prefix;

    @Value("${app.oss.upload-url-ttl-seconds:600}")
    private int uploadUrlTtlSeconds;

    @Value("${app.oss.download-url-ttl-seconds:600}")
    private int downloadUrlTtlSeconds;

    private volatile OSSClient client;

    public boolean enabled() {
        return enabled
                && notBlank(bucket)
                && notBlank(accessKeyId)
                && notBlank(accessKeySecret);
    }

    public String bucket() {
        return bucket == null ? "" : bucket;
    }

    public String region() {
        return region == null ? "" : region;
    }

    /**
     * 生成对象 Key：{prefix}/{患者标识}/{yyyyMM}/{uuid}.{ext}
     * <p>患者标识形如「徐婷-0011」（姓名-手机尾号），一个患者一个独立文件夹；前端不可指定路径。</p>
     */
    public String objectKey(String patientLabel, String fileName) {
        String ext = "";
        if (fileName != null) {
            int dot = fileName.lastIndexOf('.');
            if (dot >= 0 && dot < fileName.length() - 1) {
                ext = fileName.substring(dot).toLowerCase().replaceAll("[^a-z0-9.]", "");
            }
        }
        if (ext.isEmpty() || ext.length() > 8) {
            ext = ".bin";
        }
        String yyyyMM = new java.text.SimpleDateFormat("yyyyMM").format(new java.util.Date());
        String uuid = java.util.UUID.randomUUID().toString().replace("-", "");
        String p = (prefix == null || prefix.isBlank()) ? "media" : prefix.replaceAll("^/+|/+$", "");
        return p + "/" + folderName(patientLabel) + "/" + yyyyMM + "/" + uuid + ext;
    }

    /** 某患者对象 Key 的前缀（用于保存元数据时校验 Key 归属，防止越权写入他人前缀） */
    public String objectKeyPrefix(String patientLabel) {
        String p = (prefix == null || prefix.isBlank()) ? "media" : prefix.replaceAll("^/+|/+$", "");
        return p + "/" + folderName(patientLabel) + "/";
    }

    /** 患者标识（作为 OSS 文件夹名）：去掉路径分隔符/控制字符，规避 ..，限制长度 */
    public String folderName(String patientLabel) {
        String s = patientLabel == null ? "" : patientLabel.trim();
        s = s.replaceAll("[\\\\/]+", "_")
                .replaceAll("[\\x00-\\x1F\\x7F]", "")
                .replaceAll("\\.{2,}", "_")
                .trim();
        if (s.isEmpty()) {
            s = "patient";
        }
        if (s.length() > 80) {
            s = s.substring(0, 80);
        }
        return s;
    }

    /** 预签名 PutObject：返回 url、method、signedHeaders、expiresAt */
    public Map<String, Object> presignPut(String objectKey, String contentType, long contentLength) {
        PutObjectRequest.Builder builder = PutObjectRequest.newBuilder()
                .bucket(bucket)
                .key(objectKey);
        if (notBlank(contentType)) {
            builder.contentType(contentType);
        }
        if (contentLength > 0 && contentLength <= Integer.MAX_VALUE) {
            builder.contentLength((int) contentLength);
        }
        PresignResult result = client().presign(builder.build(),
                PresignOptions.newBuilder().expiration(Duration.ofSeconds(ttl(uploadUrlTtlSeconds))).build());
        return toPresignMap(result);
    }

    /** 预签名 GetObject：返回 url、method、signedHeaders、expiresAt */
    public Map<String, Object> presignGet(String objectKey, String downloadName) {
        GetObjectRequest.Builder builder = GetObjectRequest.newBuilder()
                .bucket(bucket)
                .key(objectKey);
        if (notBlank(downloadName)) {
            builder.responseContentDisposition("attachment; filename*=UTF-8''"
                    + java.net.URLEncoder.encode(downloadName, java.nio.charset.StandardCharsets.UTF_8)
                            .replace("+", "%20"));
        }
        PresignResult result = client().presign(builder.build(),
                PresignOptions.newBuilder().expiration(Duration.ofSeconds(ttl(downloadUrlTtlSeconds))).build());
        return toPresignMap(result);
    }

    /**
     * 读取 OSS 对象字节，仅供服务端 AI 分析使用。
     * <p>不对外暴露签名 URL，不记录对象内容；对象不存在时抛业务异常。</p>
     */
    public byte[] getBytes(String objectKey) {
        if (!enabled()) {
            throw new BizException(40001, "OSS 未配置，无法读取影像文件");
        }
        try (GetObjectResult result = client().getObject(
                GetObjectRequest.newBuilder().bucket(bucket).key(objectKey).build());
             InputStream in = result.body()) {
            return in.readAllBytes();
        } catch (ServiceException e) {
            if (e.statusCode() == 404) {
                throw new BizException(40001, "影像文件不存在或已被清理");
            }
            throw new BizException(50302, "读取对象存储失败：" + safeMessage(e));
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            throw new BizException(50302, "读取对象存储失败：" + safeMessage(e));
        }
    }

    private String safeMessage(Throwable e) {
        String m = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
        return m.length() > 120 ? m.substring(0, 120) : m;
    }

    /** HeadObject：返回 size / contentType / eTag；对象不存在返回 null */
    public Map<String, Object> head(String objectKey) {
        try {
            HeadObjectResult h = client().headObject(HeadObjectRequest.newBuilder().bucket(bucket).key(objectKey).build());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("size", h.contentLength() == null ? -1L : h.contentLength());
            m.put("contentType", h.contentType() == null ? "" : h.contentType());
            m.put("eTag", h.eTag() == null ? "" : h.eTag());
            return m;
        } catch (ServiceException e) {
            if (e.statusCode() == 404) {
                return null;
            }
            throw e;
        }
    }

    /** 删除对象；对象不存在视为成功 */
    public boolean delete(String objectKey) {
        try {
            client().deleteObject(DeleteObjectRequest.newBuilder().bucket(bucket).key(objectKey).build());
            return true;
        } catch (ServiceException e) {
            if (e.statusCode() == 404) {
                return true;
            }
            throw e;
        }
    }

    /* ---------------- 内部 ---------------- */

    private OSSClient client() {
        if (!enabled()) {
            throw new IllegalStateException("OSS 未配置");
        }
        if (client == null) {
            synchronized (this) {
                if (client == null) {
                    client = OSSClient.newBuilder()
                            .credentialsProvider(new StaticCredentialsProvider(accessKeyId, accessKeySecret))
                            .region(region)
                            .build();
                }
            }
        }
        return client;
    }

    private int ttl(int seconds) {
        return Math.max(60, Math.min(seconds, 3600));
    }

    private Map<String, Object> toPresignMap(PresignResult result) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("url", result.url());
        m.put("method", result.method());
        m.put("signedHeaders", result.signedHeaders().orElse(Map.of()));
        m.put("expiresAt", result.expiration().map(Object::toString).orElse(""));
        return m;
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }

    /** 供启动日志/健康检查使用：不输出密钥 */
    public Map<String, Object> status() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("enabled", enabled());
        m.put("bucket", enabled() ? bucket : "");
        m.put("region", region);
        m.put("endpoint", endpoint);
        return m;
    }
}
