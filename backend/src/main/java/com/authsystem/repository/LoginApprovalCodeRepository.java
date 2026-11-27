package com.authsystem.repository;

import com.authsystem.model.LoginApprovalCode;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface LoginApprovalCodeRepository extends JpaRepository<LoginApprovalCode, UUID> {

    @Query("SELECT c FROM LoginApprovalCode c JOIN FETCH c.user WHERE c.id = :id")
    Optional<LoginApprovalCode> findByIdWithUser(@Param("id") UUID id);

    @Query("""
            SELECT c FROM LoginApprovalCode c
            JOIN FETCH c.user
            WHERE c.used = false AND c.revoked = false AND c.expiresAt > :now
            ORDER BY c.createdAt DESC
            """)
    List<LoginApprovalCode> findAllActivePendingWithUser(@Param("now") Instant now);

    @Modifying
    @Query("""
            UPDATE LoginApprovalCode c
            SET c.revoked = true
            WHERE c.user.id = :userId AND c.used = false AND c.revoked = false
            """)
    int revokePendingByUserId(@Param("userId") UUID userId);
}
