import com.aliyun.sdk.service.oss2.OSSClient;
import com.aliyun.sdk.service.oss2.credentials.EnvironmentVariableCredentialsProvider;
import com.aliyun.sdk.service.oss2.exceptions.ServiceException;
import com.aliyun.sdk.service.oss2.models.CopyObjectRequest;
import com.aliyun.sdk.service.oss2.models.CopyObjectResult;
import com.aliyun.sdk.service.oss2.models.DeleteObjectRequest;
import com.aliyun.sdk.service.oss2.models.HeadObjectRequest;
import com.aliyun.sdk.service.oss2.models.HeadObjectResult;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * 一次性工具：把 OSS 对象从旧 Key 复制到新 Key（可选删除旧对象）。
 * 用法：run.sh --main OssMigrate [--delete-old] <oldKey> <newKey> [<oldKey> <newKey> ...]
 * 例：旧 media/11/202612/a.mp4 → 新 media/徐婷-0011/202612/a.mp4
 */
public class OssMigrate {

    public static void main(String[] args) throws Exception {
        boolean deleteOld = false;
        List<String> keys = new ArrayList<>();
        for (String a : args) {
            if ("--delete-old".equals(a)) deleteOld = true;
            else keys.add(a);
        }
        if (keys.isEmpty() || keys.size() % 2 != 0) {
            System.out.println("用法: --main OssMigrate [--delete-old] <oldKey> <newKey> [...]");
            System.exit(2);
        }
        String region = env("OSS_REGION", "cn-beijing");
        String bucket = env("OSS_BUCKET");
        if (bucket.isBlank()) {
            System.out.println("[FAIL] OSS_BUCKET 未配置");
            System.exit(2);
        }
        int ok = 0, fail = 0;
        try (OSSClient client = OSSClient.newBuilder()
                .credentialsProvider(new EnvironmentVariableCredentialsProvider())
                .region(region)
                .build()) {
            for (int i = 0; i < keys.size(); i += 2) {
                String oldKey = keys.get(i);
                String newKey = keys.get(i + 1);
                if (oldKey.equals(newKey)) {
                    System.out.println("[SKIP] old == new: " + oldKey);
                    continue;
                }
                try {
                    HeadObjectResult oldHead = head(client, bucket, oldKey);
                    HeadObjectResult newHead = head(client, bucket, newKey);
                    if (oldHead == null) {
                        if (newHead != null) {
                            System.out.println("[SKIP] 旧对象不存在，新对象已存在: " + newKey);
                            continue;
                        }
                        System.out.println("[FAIL] 旧对象和新对象都不存在: " + oldKey);
                        fail++;
                        continue;
                    }
                    if (newHead == null) {
                        CopyObjectResult r = client.copyObject(CopyObjectRequest.newBuilder()
                                .bucket(bucket).key(newKey)
                                .sourceBucket(bucket).sourceKey(oldKey)
                                .build());
                        newHead = head(client, bucket, newKey);
                        System.out.println("[COPY] " + oldKey + " -> " + newKey + " ETag=" + r.eTag());
                    } else {
                        System.out.println("[EXISTS] 新对象已存在，校验大小: " + newKey);
                    }
                    if (newHead == null) {
                        System.out.println("[FAIL] 复制后新对象不存在: " + newKey);
                        fail++;
                        continue;
                    }
                    if (!Objects.equals(oldHead.contentLength(), newHead.contentLength())) {
                        System.out.println("[FAIL] 大小不一致 old=" + oldHead.contentLength() + " new=" + newHead.contentLength());
                        fail++;
                        continue;
                    }
                    ok++;
                    System.out.println("[PASS] 校验通过 size=" + newHead.contentLength() + " " + newKey);
                    if (deleteOld) {
                        client.deleteObject(DeleteObjectRequest.newBuilder().bucket(bucket).key(oldKey).build());
                        System.out.println("[DELETE] 已删除旧对象: " + oldKey);
                    }
                } catch (Exception e) {
                    ServiceException se = findServiceException(e);
                    System.out.println("[FAIL] " + oldKey + " -> " + newKey + " : "
                            + (se == null ? e.getMessage() : "HTTP " + se.statusCode() + " " + se.errorCode()));
                    fail++;
                }
            }
        }
        System.out.println("=== 迁移结果：成功 " + ok + "，失败 " + fail + " ===");
        if (fail > 0) System.exit(1);
    }

    private static HeadObjectResult head(OSSClient client, String bucket, String key) throws Exception {
        try {
            return client.headObject(HeadObjectRequest.newBuilder().bucket(bucket).key(key).build());
        } catch (Exception e) {
            ServiceException se = findServiceException(e);
            if (se != null && se.statusCode() == 404) return null;
            throw e;
        }
    }

    private static ServiceException findServiceException(Throwable t) {
        while (t != null) {
            if (t instanceof ServiceException se) return se;
            t = t.getCause();
        }
        return null;
    }

    private static String env(String name) {
        return env(name, "");
    }

    private static String env(String name, String def) {
        String v = System.getenv(name);
        return v == null || v.isBlank() ? def : v.trim();
    }
}
