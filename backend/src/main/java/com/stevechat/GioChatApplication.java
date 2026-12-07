package com.stevechat;

import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;

@SpringBootApplication
public class GioChatApplication {
    public static void main(String[] args) {
        SpringApplication.run(GioChatApplication.class, args);
    }

    @Bean
    public CommandLineRunner updateSchema(JdbcTemplate jdbcTemplate) {
        return args -> {
            try (var conn = jdbcTemplate.getDataSource().getConnection()) {
                String dbProduct = conn.getMetaData().getDatabaseProductName();
                if (dbProduct != null && dbProduct.toLowerCase().contains("postgres")) {
                    jdbcTemplate.execute("ALTER TABLE users ALTER COLUMN avatar_url TYPE VARCHAR(2048)");
                } else {
                    jdbcTemplate.execute("ALTER TABLE users ALTER COLUMN avatar_url VARCHAR(2048)");
                }
            } catch (Exception ignored) {
                // Table or column might already be updated or dialect difference
            }
        };
    }
}

