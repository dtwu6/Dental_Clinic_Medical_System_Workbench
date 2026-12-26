import com.aliyun.sdk.service.oss2.OSSClient;
import com.aliyun.sdk.service.oss2.PresignOptions;
import com.aliyun.sdk.service.oss2.credentials.EnvironmentVariableCredentialsProvider;
import com.aliyun.sdk.service.oss2.exceptions.ServiceException;
import com.aliyun.sdk.service.oss2.models.*;
import com.aliyun.sdk.service.oss2.transport.BinaryData;

import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * 阿里云 OSS 连通性与权限自检（独立于业务工程）。
 * 读取环境变量：OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET / OSS_REGION / OSS_ENDPOINT / OSS_BUCKET / OSS_PREFIX
 * 测试：Bucket 信息、ACL、CORS、列举、写入、Head、读取、匿名访问、预签名上传、预签名下载、删除。
 * 测试对象统一放在 {prefix}_selftest/ 下，结束后自动清理。
 */
public class OssSelfTest {

    private static int pass = 0, fail = 0, warn = 0;
    private static final Set<String> createdKeys = new LinkedHashSet<>();

    public static void main(String[] args) {
        String ak = env("OSS_ACCESS_KEY_ID");
        String sk = env("OSS_ACCESS_KEY_SECRET");
        String region = env("OSS_REGION", "cn-beijing");
        String endpointHost = env("OSS_ENDPOINT", "oss-cn-beijing.aliyuncs.com").replaceAll("^https?://", "").replaceAll("/$", "");
        String bucket = env("OSS_BUCKET");
        String prefix = env("OSS_PREFIX", "media/");
        if (!prefix.endsWith("/")) prefix = prefix + "/";

        System.out.println("=== 阿里云 OSS 自检 ===");
        System.out.println("region  : " + region);
        System.out.println("endpoint: " + endpointHost);
        System.out.println("bucket  : " + bucket);
        System.out.println("prefix  : " + prefix);
        System.out.println("credential: " + (ak.isEmpty() || sk.isEmpty() ? "缺失" : "已从环境变量读取（不打印）"));
        if (ak.isEmpty() || sk.isEmpty() || bucket.isEmpty()) {
            System.out.println("[FAIL] 请先设置 OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET / OSS_BUCKET（可写入项目根目录 .env.oss）");
            System.exit(2);
        }

        String ts = String.valueOf(System.currentTimeMillis());
        String key1 = prefix + "_selftest/oss-selftest-" + ts + ".txt";
        String key2 = prefix + "_selftest/oss-selftest-" + ts + "-presign.txt";
        String content1 = "cosine-oss-selftest " + Instant.now();
        String content2 = "cosine-oss-presign-selftest " + Instant.now();
        HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

        try (OSSClient client = OSSClient.newBuilder()
                .credentialsProvider(new EnvironmentVariableCredentialsProvider())
                .region(region)
                .build()) {

            /* 1. Bucket 信息 */
            try {
                GetBucketInfoResult r = client.getBucketInfo(GetBucketInfoRequest.newBuilder().bucket(bucket).build());
                BucketInfo info = r.bucketInfo();
                if (info == null) throw new IllegalStateException("bucketInfo 为空");
                String grant = info.accessControlList() == null ? "?" : info.accessControlList().grant();
                String sse = info.serverSideEncryptionRule() == null ? "-" : String.valueOf(info.serverSideEncryptionRule().sseAlgorithm());
                pass("读取 Bucket 信息", "location=" + info.location() + ", extranetEndpoint=" + info.extranetEndpoint()
                        + ", storageClass=" + info.storageClass() + ", ACL=" + grant
                        + ", blockPublicAccess=" + info.blockPublicAccess() + ", versioning=" + info.versioning()
                        + ", SSE=" + sse);
                if (!"private".equalsIgnoreCase(grant)) {
                    warn("Bucket 访问控制", "当前 ACL=" + grant + "，建议改为 private（私有读写）");
                }
            } catch (Exception e) {
                failed("读取 Bucket 信息", e);
            }

            /* 1.5 权限范围（ListBuckets 能列出多少 Bucket） */
            try {
                ListBucketsResult lr = client.listBuckets(ListBucketsRequest.newBuilder().build());
                List<String> names = lr.buckets() == null ? List.of()
                        : lr.buckets().stream().map(BucketSummary::name).toList();
                if (names.size() > 1) {
                    warn("权限范围", "该 AK 可列举 " + names.size() + " 个 Bucket（" + names
                            + "），建议改用仅授权目标 Bucket 的 RAM 子账号");
                } else {
                    pass("权限范围", "ListBuckets 仅见 " + names + "（最小权限）");
                }
            } catch (Exception e) {
                ServiceException se = findServiceException(e);
                if (se != null && "AccessDenied".equalsIgnoreCase(se.errorCode())) {
                    pass("权限范围", "AK 无 ListBuckets 权限（最小权限，正常）");
                } else {
                    warn("权限范围", "ListBuckets 未通过：" + (se == null ? e.getMessage()
                            : "HTTP " + se.statusCode() + " " + se.errorCode()));
                }
            }

            /* 2. Bucket ACL */
            try {
                GetBucketAclResult r = client.getBucketAcl(GetBucketAclRequest.newBuilder().bucket(bucket).build());
                AccessControlPolicy p = r.accessControlPolicy();
                String grant = p == null || p.accessControlList() == null ? "?" : p.accessControlList().grant();
                pass("GetBucketAcl", "grant=" + grant);
            } catch (Exception e) {
                failed("GetBucketAcl", e);
            }

            /* 3. CORS */
            try {
                GetBucketCorsResult r = client.getBucketCors(GetBucketCorsRequest.newBuilder().bucket(bucket).build());
                CORSConfiguration cfg = r.corsConfiguration();
                List<CORSRule> rules = cfg == null || cfg.corsRules() == null ? List.of() : cfg.corsRules();
                if (rules.isEmpty()) {
                    warn("Bucket CORS", "未配置 CORS 规则（浏览器直传 PUT 前需配置 PutBucketCors；不阻塞服务端调用）");
                } else {
                    List<String> desc = new ArrayList<>();
                    boolean hasPut = false, hasGet = false;
                    for (CORSRule rule : rules) {
                        List<String> methods = rule.allowedMethods() == null ? List.of() : rule.allowedMethods();
                        if (methods.stream().anyMatch(m -> m.equalsIgnoreCase("PUT"))) hasPut = true;
                        if (methods.stream().anyMatch(m -> m.equalsIgnoreCase("GET"))) hasGet = true;
                        desc.add("origins=" + rule.allowedOrigins() + " methods=" + methods + " headers=" + rule.allowedHeaders());
                    }
                    pass("Bucket CORS", rules.size() + " 条规则; " + desc);
                    if (!hasPut) warn("Bucket CORS", "已有规则但未包含 PUT，浏览器直传会失败");
                    if (!hasGet) warn("Bucket CORS", "已有规则但未包含 GET，浏览器 fetch 读取（如 docx 预览）会失败");
                }
            } catch (Exception e) {
                ServiceException se = findServiceException(e);
                String code = se == null || se.errorCode() == null ? "" : se.errorCode();
                if (se != null && (code.contains("NoSuchCORSConfiguration") || se.statusCode() == 404)) {
                    warn("Bucket CORS", "未配置 CORS 规则（" + code + "）；浏览器直传 PUT 前需配置 PutBucketCors");
                } else {
                    failed("Bucket CORS", e);
                }
            }

            /* 4. 列举对象 */
            try {
                ListObjectsV2Result r = client.listObjectsV2(ListObjectsV2Request.newBuilder()
                        .bucket(bucket).prefix(prefix).maxKeys(5L).build());
                List<String> keys = r.contents() == null ? List.of() : r.contents().stream().map(ObjectSummary::key).toList();
                pass("ListObjectsV2（前缀 " + prefix + "）", "keyCount=" + r.keyCount() + ", 示例=" + keys);
            } catch (Exception e) {
                failed("ListObjectsV2", e);
            }

            /* 5. PutObject */
            boolean putOk = false;
            try {
                PutObjectResult r = client.putObject(PutObjectRequest.newBuilder()
                        .bucket(bucket).key(key1)
                        .contentType("text/plain; charset=utf-8")
                        .body(BinaryData.fromString(content1))
                        .build());
                createdKeys.add(key1);
                putOk = true;
                pass("PutObject 写入", "key=" + key1 + ", ETag=" + r.eTag());
            } catch (Exception e) {
                failed("PutObject 写入", e);
            }

            /* 6. HeadObject */
            if (putOk) {
                try {
                    HeadObjectResult h = client.headObject(HeadObjectRequest.newBuilder().bucket(bucket).key(key1).build());
                    pass("HeadObject 元数据", "contentLength=" + h.contentLength()
                            + ", contentType=" + h.contentType() + ", ETag=" + h.eTag());
                } catch (Exception e) {
                    failed("HeadObject", e);
                }
                /* 7. GetObject */
                try (GetObjectResult g = client.getObject(GetObjectRequest.newBuilder().bucket(bucket).key(key1).build());
                     InputStream in = g.body()) {
                    byte[] bytes = in.readAllBytes();
                    String got = new String(bytes, StandardCharsets.UTF_8);
                    if (content1.equals(got)) {
                        pass("GetObject 读取", "字节数=" + bytes.length + "，内容一致");
                    } else {
                        failed("GetObject 读取", "内容不一致");
                    }
                } catch (Exception e) {
                    failed("GetObject 读取", e);
                }
                /* 8. 匿名访问（应为 403） */
                try {
                    String anonUrl = "https://" + bucket + "." + endpointHost + "/" + key1;
                    HttpResponse<String> resp = http.send(HttpRequest.newBuilder(URI.create(anonUrl))
                            .timeout(Duration.ofSeconds(15)).GET().build(), HttpResponse.BodyHandlers.ofString());
                    if (resp.statusCode() == 200) {
                        warn("匿名访问测试", "HTTP 200！对象可匿名读取，Bucket/对象不是私有，存在隐私风险");
                    } else if (resp.statusCode() == 403 || resp.statusCode() == 404) {
                        pass("匿名访问测试（应拒绝）", "HTTP " + resp.statusCode());
                    } else {
                        warn("匿名访问测试", "HTTP " + resp.statusCode());
                    }
                } catch (Exception e) {
                    warn("匿名访问测试", "请求失败：" + e.getMessage());
                }
            }

            /* 9. 预签名 PUT 直传 */
            boolean presignPutOk = false;
            try {
                PresignResult pre = client.presign(PutObjectRequest.newBuilder()
                                .bucket(bucket).key(key2)
                                .contentType("text/plain; charset=utf-8")
                                .build(),
                        PresignOptions.newBuilder().expiration(Duration.ofMinutes(10)).build());
                URI preUri = URI.create(pre.url());

                /* 9.1 浏览器 CORS 预检：模拟页面地址栏 Origin 发 OPTIONS */
                for (String origin : List.of("http://127.0.0.1:8080", "https://dental.example.com")) {
                    HttpResponse<String> opt = http.send(HttpRequest.newBuilder(preUri)
                            .timeout(Duration.ofSeconds(30))
                            .header("Origin", origin)
                            .header("Access-Control-Request-Method", "PUT")
                            .header("Access-Control-Request-Headers", "content-type")
                            .method("OPTIONS", HttpRequest.BodyPublishers.noBody())
                            .build(), HttpResponse.BodyHandlers.ofString());
                    String acao = opt.headers().firstValue("Access-Control-Allow-Origin").orElse("");
                    String acam = opt.headers().firstValue("Access-Control-Allow-Methods").orElse("");
                    String acah = opt.headers().firstValue("Access-Control-Allow-Headers").orElse("");
                    if (opt.statusCode() == 200 && origin.equals(acao)) {
                        pass("CORS 预检 OPTIONS（" + origin + "）", "HTTP 200, ACAO=" + acao
                                + ", methods=" + acam + ", headers=" + acah);
                    } else {
                        failed("CORS 预检 OPTIONS（" + origin + "）", "HTTP " + opt.statusCode()
                                + ", ACAO=" + acao + ", methods=" + acam + ", headers=" + acah);
                    }
                }

                /* 9.2 带 Origin 的预签名 PUT（浏览器直传等价请求） */
                HttpRequest.Builder rb = HttpRequest.newBuilder(preUri)
                        .timeout(Duration.ofSeconds(60))
                        .header("Content-Type", "text/plain; charset=utf-8")
                        .header("Origin", "http://127.0.0.1:8080")
                        .PUT(HttpRequest.BodyPublishers.ofString(content2));
                if (pre.signedHeaders().isPresent()) {
                    pre.signedHeaders().get().forEach(rb::setHeader);
                }
                HttpResponse<String> resp = http.send(rb.build(), HttpResponse.BodyHandlers.ofString());
                if (resp.statusCode() >= 200 && resp.statusCode() < 300) {
                    createdKeys.add(key2);
                    presignPutOk = true;
                    String putAcao = resp.headers().firstValue("Access-Control-Allow-Origin").orElse("");
                    String expose = resp.headers().firstValue("Access-Control-Expose-Headers").orElse("");
                    pass("预签名 PUT 上传", "HTTP " + resp.statusCode() + ", scheme=" + preUri.getScheme()
                            + ", host=" + preUri.getHost() + ", method=" + pre.method()
                            + ", CORS_ACAO=" + putAcao + ", expose=" + expose);
                    if ("http://127.0.0.1:8080".equals(putAcao)) {
                        pass("PUT 响应 CORS 头", "ACAO=" + putAcao + ", Expose-Headers=" + expose);
                    } else {
                        warn("PUT 响应 CORS 头", "未返回预期 ACAO（" + putAcao + "）");
                    }
                } else {
                    failed("预签名 PUT 上传", "HTTP " + resp.statusCode() + " " + resp.body());
                }
            } catch (Exception e) {
                failed("预签名 PUT 上传", e);
            }

            /* 10. 预签名 GET 下载 */
            if (presignPutOk) {
                try {
                    PresignResult getPre = client.presign(
                            GetObjectRequest.newBuilder().bucket(bucket).key(key2).build(),
                            PresignOptions.newBuilder().expiration(Duration.ofMinutes(5)).build());
                    HttpResponse<String> resp = http.send(HttpRequest.newBuilder(URI.create(getPre.url()))
                            .timeout(Duration.ofSeconds(30)).GET().build(), HttpResponse.BodyHandlers.ofString());
                    if (resp.statusCode() == 200 && content2.equals(resp.body())) {
                        pass("预签名 GET 下载", "HTTP 200，内容一致");
                    } else {
                        failed("预签名 GET 下载", "HTTP " + resp.statusCode() + " " + resp.body());
                    }
                } catch (Exception e) {
                    failed("预签名 GET 下载", e);
                }
            }

        } catch (Exception e) {
            failed("创建 OSSClient / 总体流程", e);
        } finally {
            /* 11. 清理测试对象 */
            try (OSSClient cleanup = OSSClient.newBuilder()
                    .credentialsProvider(new EnvironmentVariableCredentialsProvider())
                    .region(region).build()) {
                for (String k : createdKeys) {
                    try {
                        cleanup.deleteObject(DeleteObjectRequest.newBuilder().bucket(bucket).key(k).build());
                        pass("DeleteObject 清理", k);
                    } catch (Exception e) {
                        failed("DeleteObject 清理", e);
                    }
                }
                /* 确认测试目录已清空 */
                try {
                    ListObjectsV2Result rest = cleanup.listObjectsV2(ListObjectsV2Request.newBuilder()
                            .bucket(bucket).prefix(prefix + "_selftest/").maxKeys(10L).build());
                    int left = rest.keyCount() == null ? 0 : rest.keyCount();
                    if (left == 0) {
                        pass("清理确认", "前缀 " + prefix + "_selftest/ 无残留对象");
                    } else {
                        warn("清理确认", "前缀 " + prefix + "_selftest/ 仍有 " + left + " 个对象");
                    }
                } catch (Exception e) {
                    warn("清理确认", "列举失败：" + e.getMessage());
                }
            } catch (Exception e) {
                warn("清理", "清理客户端创建失败：" + e.getMessage());
            }
        }

        System.out.println();
        System.out.println("=== 结果：通过 " + pass + "，失败 " + fail + "，警告 " + warn + " ===");
        if (fail > 0) System.exit(1);
    }

    private static String env(String name) {
        return env(name, "");
    }

    private static String env(String name, String def) {
        String v = System.getenv(name);
        return v == null || v.isBlank() ? def : v.trim();
    }

    private static void pass(String step, String detail) {
        pass++;
        System.out.println("[PASS] " + step + (detail.isBlank() ? "" : " — " + detail));
    }

    private static void warn(String step, String detail) {
        warn++;
        System.out.println("[WARN] " + step + (detail.isBlank() ? "" : " — " + detail));
    }

    private static void failed(String step, String detail) {
        fail++;
        System.out.println("[FAIL] " + step + (detail.isBlank() ? "" : " — " + detail));
    }

    private static void failed(String step, Exception e) {
        ServiceException se = findServiceException(e);
        if (se != null) {
            failed(step, "HTTP " + se.statusCode() + ", code=" + se.errorCode() + ", msg=" + se.errorMessage());
        } else {
            failed(step, e.getClass().getSimpleName() + ": " + e.getMessage());
        }
    }

    private static ServiceException findServiceException(Throwable t) {
        while (t != null) {
            if (t instanceof ServiceException se) return se;
            t = t.getCause();
        }
        return null;
    }
}
