import express from "express"
import type { Request,Response } from "express";
import { authMiddleware } from "../middleware/authMiddleware";
import { db } from "../prisma/db";

const router = express.Router();


router.post("/",authMiddleware,async(req:Request,res:Response)=>{
    try{
        const userId = req.userId;
        const {groupName} = req.body;

        if(!groupName){
            return res.status(401).json({message:"Group Name is required"});
        }

        const result = await db.transaction(async(tx)=>{
            const group =await tx.orm.public.Group.create({
                name:groupName
            })

            const addMember = await tx.orm.public.GroupMember.create({
                userId:userId,
                groupId:group.id
            })

            return {groupName:group, memberAdded:addMember.userId};
        })

        return res.status(201).json({message:"Group Created Successfully",result});

    }catch(err){
        console.log("Error while creating group",err);
        return res.status(500).json({message:"Something Went Wrong"});
    }
})

router.get("/",async(req:Request,res:Response)=>{
    try{
        const userId = req.userId;

        const foundGroups = await db.orm.public.GroupMember.where({userId}).include("group").all();

        console.log(foundGroups);

        if(foundGroups.length==0){
            return res.status(404).json({message:"You are not in any group"});
        }

        return res.status(200).json({message:"Groups Fetched Successfully",name:foundGroups.map(item=>item.group)})

    }catch(err){
        console.log("Error while fetching groups",err);
        return res.status(500).json({message:"Something went wrong"})
    }
})

export default router;