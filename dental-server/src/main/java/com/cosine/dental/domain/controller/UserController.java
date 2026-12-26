package com.cosine.dental.domain.controller;

import java.util.List;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.cosine.dental.common.ApiResponse;
import com.cosine.dental.domain.entity.SysUser;
import com.cosine.dental.domain.mapper.SysUserMapper;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 业务接口示例：演示 MyBatis-Plus 用法。
 * 正式开发时按 PRD 第 14 章逐个补齐（鉴权、分页、错误码）。
 */
@RestController
@RequestMapping("/api/users")
public class UserController {

    private final SysUserMapper userMapper;

    public UserController(SysUserMapper userMapper) {
        this.userMapper = userMapper;
    }

    @GetMapping
    public ApiResponse<List<SysUser>> list(@RequestParam(required = false) String role) {
        List<SysUser> list = userMapper.selectList(
                Wrappers.<SysUser>lambdaQuery()
                        .eq(role != null && !role.isBlank(), SysUser::getRole, role)
                        .orderByAsc(SysUser::getId));
        list.forEach(u -> u.setPassword(null));
        return ApiResponse.ok(list);
    }
}
