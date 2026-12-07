package com.stevechat.config;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Normalizes Supabase / Render PostgreSQL URLs (postgres:// or postgresql://)
 * into valid JDBC URLs and configures PostgreSQL driver/dialect automatically.
 */
public class DatabaseUrlEnvironmentPostProcessor implements EnvironmentPostProcessor {

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        String rawUrl = firstNonBlank(
                environment.getProperty("SPRING_DATASOURCE_URL"),
                environment.getProperty("DATABASE_URL"),
                environment.getProperty("spring.datasource.url")
        );

        if (rawUrl == null || rawUrl.isBlank()) {
            return;
        }

        String trimmed = rawUrl.trim();
        Map<String, Object> overrides = new LinkedHashMap<>();

        if (trimmed.startsWith("postgres://") || trimmed.startsWith("postgresql://")) {
            try {
                URI uri = new URI(trimmed);
                String host = uri.getHost();
                int port = uri.getPort() > 0 ? uri.getPort() : 5432;
                String path = uri.getRawPath();
                if (path == null || path.isBlank() || path.equals("/")) {
                    path = "/postgres";
                }

                String query = uri.getRawQuery();
                StringBuilder jdbcQuery = new StringBuilder();
                if (query != null && !query.isBlank()) {
                    jdbcQuery.append(query);
                }
                if (jdbcQuery.indexOf("sslmode=") < 0) {
                    if (jdbcQuery.length() > 0) jdbcQuery.append("&");
                    jdbcQuery.append("sslmode=require");
                }
                // Supabase PgBouncer Transaction Pooler uses port 6543
                if (port == 6543 && jdbcQuery.indexOf("prepareThreshold=") < 0) {
                    if (jdbcQuery.length() > 0) jdbcQuery.append("&");
                    jdbcQuery.append("prepareThreshold=0");
                }

                String jdbcUrl = "jdbc:postgresql://" + host + ":" + port + path
                        + (jdbcQuery.length() > 0 ? "?" + jdbcQuery : "");
                overrides.put("spring.datasource.url", jdbcUrl);

                String userInfo = uri.getRawUserInfo();
                if (userInfo != null && !userInfo.isBlank()) {
                    String[] parts = userInfo.split(":", 2);
                    if (parts.length >= 1 && !parts[0].isBlank()) {
                        overrides.put("spring.datasource.username", URLDecoder.decode(parts[0], StandardCharsets.UTF_8));
                    }
                    if (parts.length == 2 && !parts[1].isBlank()) {
                        overrides.put("spring.datasource.password", URLDecoder.decode(parts[1], StandardCharsets.UTF_8));
                    }
                }
                trimmed = jdbcUrl;
            } catch (Exception ignored) {
                // Keep original URL if URI parsing fails
            }
        }

        if (trimmed.startsWith("jdbc:postgresql:")) {
            overrides.putIfAbsent("spring.datasource.driver-class-name", "org.postgresql.Driver");
            overrides.putIfAbsent("spring.jpa.database-platform", "org.hibernate.dialect.PostgreSQLDialect");
        }

        if (!overrides.isEmpty()) {
            environment.getPropertySources().addFirst(new MapPropertySource("supabaseDatasourceOverrides", overrides));
        }
    }

    private String firstNonBlank(String... values) {
        if (values == null) return null;
        for (String value : values) {
            if (value != null && !value.isBlank() && !value.trim().startsWith("jdbc:h2:")) {
                return value;
            }
        }
        return null;
    }
}
